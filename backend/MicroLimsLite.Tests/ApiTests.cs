using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Mvc.Testing;

namespace MicroLimsLite.Tests;

public class ApiFactory : WebApplicationFactory<Program>
{
    public string DataDir { get; } = Path.Combine(Path.GetTempPath(), "mll-test-" + Guid.NewGuid().ToString("N"));

    protected override void ConfigureWebHost(Microsoft.AspNetCore.Hosting.IWebHostBuilder builder)
    {
        builder.UseSetting("DataDirectory", DataDir);
        builder.UseSetting("Urls", "http://127.0.0.1:0");
        builder.UseSetting("LoginAttemptsPerMinute", "1000");
        foreach (var (k, v) in Settings) builder.UseSetting(k, v);
    }

    protected virtual IEnumerable<(string, string)> Settings => [];

    public HttpClient NewClient() => CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
}

public class ApiTests : IClassFixture<ApiFactory>
{
    private readonly ApiFactory _f;
    public ApiTests(ApiFactory f) => _f = f;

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

    private async Task<HttpClient> Analyst()
    {
        var sup = await Supervisor();
        await sup.PostAsJsonAsync("/api/users", new { username = "ana", displayName = "Ana", role = "Analyst", password = "secret-two" });
        var c = _f.NewClient();
        (await c.PostAsJsonAsync("/api/auth/login", new { username = "ana", password = "secret-two" })).EnsureSuccessStatusCode();
        return c;
    }

    [Fact]
    public async Task ProtectedEndpoint_WithoutLogin_Is401()
    {
        var c = _f.NewClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/tests")).StatusCode);
    }

    [Fact]
    public async Task FirstUser_OnlyOnce_AndWrongPasswordRejected()
    {
        await Supervisor();
        var c = _f.NewClient();
        var again = await c.PostAsJsonAsync("/api/setup/first-user", new { username = "eve", displayName = "", password = "secret-nine" });
        Assert.Equal(HttpStatusCode.Forbidden, again.StatusCode);
        var bad = await c.PostAsJsonAsync("/api/auth/login", new { username = "sue", password = "nope" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
    }

    [Fact]
    public async Task Analyst_CannotEditMasterData_SupervisorCan()
    {
        var ana = await Analyst();
        var sup = await Supervisor();
        var tests = await sup.GetFromJsonAsync<JsonElement>("/api/tests");
        var tamc = tests.EnumerateArray().First(t => t.GetProperty("code").GetString() == "TAMC").GetProperty("id").GetInt32();
        var room = (await sup.GetFromJsonAsync<JsonElement>("/api/locations?category=EnvironmentalMonitoring"))
            .EnumerateArray().First().GetProperty("id").GetInt32();
        var body = new { testDefId = tamc, locationId = room, sampleType = "PassiveAirSample", alert = "10", action = "25", spec = "" , unit = "CFU/plate" };

        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsJsonAsync("/api/limits", body)).StatusCode);
        (await sup.PostAsJsonAsync("/api/limits", body)).EnsureSuccessStatusCode();

        var limits = await ana.GetFromJsonAsync<JsonElement>($"/api/limits?locationId={room}");
        Assert.Contains(limits.EnumerateArray(), l => l.GetProperty("alert").GetString() == "10");

        var bad = await sup.PostAsJsonAsync("/api/limits", body with { alert = "lots" });
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
    }

    [Fact]
    public async Task EnterSearchReportExportAndBackup()
    {
        var ana = await Analyst();
        var water = (await ana.GetFromJsonAsync<JsonElement>("/api/locations?category=Water"))
            .EnumerateArray().First(l => l.GetProperty("name").GetString() == "SP301").GetProperty("id").GetInt32();
        var received = await ana.PostAsJsonAsync("/api/samples/receive", new
        {
            category = "Water",
            rows = new[] { new { locationId = water, sampledAt = "2026-11-10T09:00:00", causeOfTesting = "Routine", controlNumber = "CTL-1", storageCondition = "RoomTemperature" } },
        });
        received.EnsureSuccessStatusCode();
        var sampleId = (await received.Content.ReadFromJsonAsync<JsonElement>())[0].GetProperty("id").GetInt32();

        var register = await (await ana.PostAsJsonAsync("/api/samples/register", new { filter = new { categories = new[] { "Water" } } }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(register.GetProperty("counts").GetProperty("Received").GetInt32() >= 1);

        var pending = await (await ana.PostAsJsonAsync("/api/samples/pending", new { categories = new[] { "Water" } }))
            .Content.ReadFromJsonAsync<JsonElement>();
        var tamc = pending.EnumerateArray().First(p => p.GetProperty("sampleId").GetInt32() == sampleId && p.GetProperty("testCode").GetString() == "TAMC-Water")
            .GetProperty("resultId").GetInt32();

        var invalid = await ana.PostAsJsonAsync("/api/results/enter", new { entries = new[] { new { resultId = tamc, rawValue = "many" } } });
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Contains("not a valid count", (await invalid.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());

        var res = await ana.PostAsJsonAsync("/api/results/enter", new { entries = new[] { new { resultId = tamc, rawValue = "75" } } });
        res.EnsureSuccessStatusCode();
        Assert.Equal("ActionLimitExceeded", (await res.Content.ReadFromJsonAsync<JsonElement>())[0].GetProperty("status").GetString());

        var sample = await ana.GetFromJsonAsync<JsonElement>($"/api/samples/{sampleId}");
        Assert.Equal("ResultsComplete", sample.GetProperty("status").GetString());
        Assert.Equal("CTL-1", sample.GetProperty("controlNumber").GetString());

        var lookups = await ana.GetFromJsonAsync<JsonElement>("/api/lookups?listKey=CauseOfTesting");
        Assert.Contains(lookups.EnumerateArray(), l => l.GetProperty("name").GetString() == "Routine");
        Assert.Equal(HttpStatusCode.Forbidden, (await ana.PostAsJsonAsync("/api/lookups", new { listKey = "Sampler", name = "Ali" })).StatusCode);

        var search = await (await ana.PostAsJsonAsync("/api/results/search", new { filter = new { q = "SP301", excursionsOnly = true } }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(search.GetProperty("total").GetInt32() >= 1);

        var report = await (await ana.PostAsJsonAsync("/api/reports/run", new { filter = new { category = "Water" }, groupBy = "month" }))
            .Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains(report.GetProperty("groups").EnumerateArray(), g => g.GetProperty("key").GetString() == "2026-11");

        var xlsx = await ana.PostAsJsonAsync("/api/reports/export", new { title = "Water Nov", definition = new { filter = new { category = "Water" }, groupBy = "subject" } });
        xlsx.EnsureSuccessStatusCode();
        using (var wb = new XLWorkbook(await xlsx.Content.ReadAsStreamAsync()))
        {
            Assert.Equal("Water Nov", wb.Worksheet("Summary").Cell(1, 1).GetString());
            Assert.Equal("Sample ID", wb.Worksheet("Results").Cell(4, 1).GetString());
        }

        var all = await ana.GetAsync("/api/export/all");
        all.EnsureSuccessStatusCode();
        using (var wb = new XLWorkbook(await all.Content.ReadAsStreamAsync()))
            Assert.True(wb.Worksheet("Results").LastRowUsed()!.RowNumber() >= 5);

        Assert.Equal(HttpStatusCode.Forbidden, (await ana.GetAsync("/api/backup")).StatusCode);
        var sup = await Supervisor();
        var backup = await sup.GetAsync("/api/backup");
        backup.EnsureSuccessStatusCode();
        var bytes = await backup.Content.ReadAsByteArrayAsync();
        Assert.StartsWith("SQLite format 3", System.Text.Encoding.ASCII.GetString(bytes, 0, 15));

        var dash = await ana.GetFromJsonAsync<JsonElement>("/api/dashboard");
        Assert.True(dash.GetProperty("pendingReview").GetInt32() >= 1);
    }
}

public class PublicServerFactory : ApiFactory
{
    protected override IEnumerable<(string, string)> Settings => [("SetupKey", "lab-key-123"), ("LoginAttemptsPerMinute", "3")];
}

public class PublicServerTests(PublicServerFactory f) : IClassFixture<PublicServerFactory>
{
    [Fact]
    public async Task FirstUser_RequiresSetupKey_AndLoginIsRateLimited()
    {
        var c = f.NewClient();
        var status = await c.GetFromJsonAsync<JsonElement>("/api/setup/status");
        Assert.True(status.GetProperty("setupKeyRequired").GetBoolean());

        var noKey = await c.PostAsJsonAsync("/api/setup/first-user", new { username = "boss", displayName = "", password = "long-enough" });
        Assert.Equal(HttpStatusCode.Forbidden, noKey.StatusCode);
        var shortPw = await c.PostAsJsonAsync("/api/setup/first-user", new { username = "boss", displayName = "", password = "short", setupKey = "lab-key-123" });
        Assert.Equal(HttpStatusCode.BadRequest, shortPw.StatusCode);
        // third attempt this minute is still allowed
        (await c.PostAsJsonAsync("/api/setup/first-user", new { username = "boss", displayName = "", password = "long-enough", setupKey = "lab-key-123" })).EnsureSuccessStatusCode();

        var other = f.NewClient();
        var codes = new List<HttpStatusCode>();
        for (var i = 0; i < 4; i++)
            codes.Add((await other.PostAsJsonAsync("/api/auth/login", new { username = "boss", password = "guess" + i })).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, codes[^1]);

        Assert.Equal("ok", (await c.GetFromJsonAsync<JsonElement>("/api/health")).GetProperty("status").GetString());
    }
}
