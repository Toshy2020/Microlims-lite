using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using ClosedXML.Excel;

namespace MicroLimsLite.Tests;

public class MachineApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _f;
    public MachineApiTests(ApiFactory f) => _f = f;

    private async Task<HttpClient> Supervisor()
    {
        var c = _f.NewClient();
        var status = await c.GetFromJsonAsync<JsonElement>("/api/setup/status");
        if (status.GetProperty("needsFirstUser").GetBoolean())
            (await c.PostAsJsonAsync("/api/setup/first-user", new { username = "Sue", displayName = "Sue S", password = "secret-one" })).EnsureSuccessStatusCode();
        else
            (await c.PostAsJsonAsync("/api/auth/login", new { username = "sue", password = "secret-one" })).EnsureSuccessStatusCode();
        return c;
    }

    private static byte[] Workbook()
    {
        using var ms = new MemoryStream();
        using var wb = new XLWorkbook();
        var ws = wb.AddWorksheet("Sheet1");
        string[] head = ["Equipment name", "Equipment code", "Part name", "Part code", "Micro sample type"];
        for (var i = 0; i < head.Length; i++) ws.Cell(1, i + 1).Value = head[i];
        string[][] rows = [["Wizard mill", "WM-1", "Bowl", "01", "Swab and Rinse"], ["Wizard mill", "WM-1", "Lid", "02", "Swab"], ["CTX", "", "Bowl", "09", "Rinse"], ["Wizard mill", "WM-1", "Odd", "03", "Wipe"]];
        for (var r = 0; r < rows.Length; r++) for (var c = 0; c < rows[r].Length; c++) ws.Cell(r + 2, c + 1).Value = rows[r][c];
        wb.SaveAs(ms);
        return ms.ToArray();
    }

    [Fact]
    public async Task Wizard_Upload_Plan_Commit_ThenAnalystCannotUseIt_AndReceivingShowsBothSampleTypes()
    {
        var sup = await Supervisor();
        var tests = await sup.GetFromJsonAsync<JsonElement>("/api/tests");
        var test = tests.EnumerateArray().First(t => t.GetProperty("code").GetString() == "After cleaning TAMC").GetProperty("id").GetInt32();

        using var form = new MultipartFormDataContent { { new ByteArrayContent(Workbook()), "file", "Parts.xlsx" } };
        var up = await sup.PostAsync("/api/machines/import/upload", form);
        up.EnsureSuccessStatusCode();
        var upload = await up.Content.ReadFromJsonAsync<JsonElement>();
        var token = upload.GetProperty("token").GetString();
        Assert.Equal(4, upload.GetProperty("rowCount").GetInt32());
        Assert.Equal("Equipment name", upload.GetProperty("headers")[0].GetString());

        var body = new
        {
            token,
            mapping = new { machine = 0, machineCode = 1, department = (int?)null, part = 2, partCode = 3, method = 4 },
            options = new { createMachines = true, skipExisting = true, updateMethod = false, testDefId = test },
            decisions = new { },
        };
        var plan = await (await sup.PostAsJsonAsync("/api/machines/import/plan", body)).Content.ReadFromJsonAsync<JsonElement>();
        var s = plan.GetProperty("summary");
        Assert.Equal((4, 3, 1, 1, 1, 0), (s.GetProperty("totalRows").GetInt32(), s.GetProperty("newParts").GetInt32(), s.GetProperty("errors").GetInt32(),
            s.GetProperty("newMachines").GetInt32(), s.GetProperty("twoTestRows").GetInt32(), s.GetProperty("duplicatesSkipped").GetInt32()));

        var commit = await sup.PostAsJsonAsync("/api/machines/import/commit", body);
        commit.EnsureSuccessStatusCode();
        var result = await commit.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(3, result.GetProperty("partsCreated").GetInt32());
        Assert.Equal(4, result.GetProperty("testRowsCreated").GetInt32());
        // the token is single use
        Assert.Equal(HttpStatusCode.BadRequest, (await sup.PostAsJsonAsync("/api/machines/import/commit", body)).StatusCode);

        var list = await sup.GetFromJsonAsync<JsonElement>("/api/machines?q=Wizard");
        var machine = Assert.Single(list.GetProperty("items").EnumerateArray());
        var id = machine.GetProperty("id").GetInt32();
        Assert.Equal("WM-1", machine.GetProperty("code").GetString());
        Assert.Equal(3, machine.GetProperty("testRows").GetInt32());
        var detail = await sup.GetFromJsonAsync<JsonElement>($"/api/machines/{id}");
        var bowl = detail.GetProperty("parts").EnumerateArray().First(p => p.GetProperty("name").GetString() == "Bowl");
        Assert.Equal("Swab+Rinse", bowl.GetProperty("method").GetString());
        Assert.Equal(2, bowl.GetProperty("rows").GetArrayLength());

        // edit the part through the API and receive an AC sample for the machine: the checklist offers both sample types
        var partId = bowl.GetProperty("id").GetInt32();
        (await sup.PutAsJsonAsync($"/api/parts/{partId}", new { name = "Bowl", code = "01", method = "Swab + Rinse", testDefId = test, spec = "NMT 10", unit = "", isActive = true })).EnsureSuccessStatusCode();
        var dup = await sup.PostAsJsonAsync($"/api/machines/{id}/parts", new { name = " bowl ", code = "", method = "Swab", testDefId = test });
        Assert.Equal(HttpStatusCode.BadRequest, dup.StatusCode);
        var checklist = await sup.GetFromJsonAsync<JsonElement>($"/api/groups/{id}/checklist");
        var tests4 = checklist.GetProperty("locations").EnumerateArray().First(l => l.GetProperty("location").GetProperty("name").GetString() == "Bowl").GetProperty("tests");
        Assert.Equal(["Rinse", "Swab"], tests4.EnumerateArray().Select(t => t.GetProperty("sampleType").GetString()!).Order());

        await sup.PostAsJsonAsync("/api/users", new { username = "ana", displayName = "Ana", role = "Analyst", password = "secret-two" });
        var ana = _f.NewClient();
        (await ana.PostAsJsonAsync("/api/auth/login", new { username = "ana", password = "secret-two" })).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsJsonAsync("/api/machines/import/plan", body)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsJsonAsync("/api/machines", new { name = "Nope" })).StatusCode);
    }

    [Fact]
    public async Task DeleteMachine_RemovesUnusedMachineWithParts_ButRefusesOneWithSamples()
    {
        var sup = await Supervisor();
        var tests = await sup.GetFromJsonAsync<JsonElement>("/api/tests");
        var test = tests.EnumerateArray().First(t => t.GetProperty("code").GetString() == "After cleaning TAMC").GetProperty("id").GetInt32();
        async Task<int> NewMachine(string name)
        {
            var m = await (await sup.PostAsJsonAsync("/api/machines", new { name, code = "", departmentId = (int?)null })).Content.ReadFromJsonAsync<JsonElement>();
            var id = m.GetProperty("id").GetInt32();
            (await sup.PostAsJsonAsync($"/api/machines/{id}/parts", new { name = "Bowl", code = "01", method = "Swab", testDefId = test, spec = "NMT 100", unit = "" })).EnsureSuccessStatusCode();
            return id;
        }

        var unused = await NewMachine("Delete me");
        var del = await sup.DeleteAsync($"/api/machines/{unused}");
        Assert.Equal(HttpStatusCode.OK, del.StatusCode);
        Assert.Equal(1, (await del.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("parts").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await sup.GetAsync($"/api/machines/{unused}")).StatusCode);

        var used = await NewMachine("Keep me");
        (await sup.PostAsJsonAsync("/api/samples/receive", new
        {
            category = "AfterCleaning",
            rows = new[] { new { groupId = used, sampledAt = DateTime.Now, causeOfTesting = "Routine", previousProduct = "P", previousBatch = "B1" } },
        })).EnsureSuccessStatusCode();
        var refused = await sup.DeleteAsync($"/api/machines/{used}");
        Assert.Equal(HttpStatusCode.BadRequest, refused.StatusCode);
        Assert.Contains("Switch it off", await refused.Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.OK, (await sup.GetAsync($"/api/machines/{used}")).StatusCode);
    }
}
