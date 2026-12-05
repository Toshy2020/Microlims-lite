using System.Security.Claims;
using System.IO.Compression;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public class ErrorMiddleware(RequestDelegate next, ILogger<ErrorMiddleware> log)
{
    public async Task Invoke(HttpContext ctx)
    {
        try
        {
            await next(ctx);
        }
        catch (Exception ex) when (ex is ValidationException or ForbiddenException or NotFoundException or BadHttpRequestException)
        {
            ctx.Response.StatusCode = ex switch
            {
                ForbiddenException => 403,
                NotFoundException => 404,
                _ => 400,
            };
            await ctx.Response.WriteAsJsonAsync(new { error = ex.Message });
        }
        catch (DbUpdateException ex)
        {
            log.LogWarning(ex, "Database update failed");
            ctx.Response.StatusCode = 400;
                        await ctx.Response.WriteAsJsonAsync(new { error = "Could not save changes due to a data conflict or constraint violation." });
        }
    }
}

public static class UserExtensions
{
    public static CurrentUser Current(this ClaimsPrincipal p) =>
        new(p.Identity?.Name ?? "", Enum.TryParse<UserRole>(p.FindFirstValue(ClaimTypes.Role), out var r) ? r : UserRole.Analyst);
}

/// <summary>Used by `dotnet ef` to create migrations.</summary>
public class DesignTimeFactory : IDesignTimeDbContextFactory<LabDbContext>
{
    public LabDbContext CreateDbContext(string[] args) =>
        new(new DbContextOptionsBuilder<LabDbContext>().UseSqlite("Data Source=design.db",
            o => o.MigrationsAssembly(typeof(DesignTimeFactory).Assembly.GetName().Name)).Options);
}

/// <summary>Copies the database to Backup:Folder once a day (keeps the newest Backup:Keep files, default 30).</summary>
public class DailyBackupService(IServiceProvider services, IConfiguration config, ILogger<DailyBackupService> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var folder = config["Backup:Folder"];
        if (string.IsNullOrWhiteSpace(folder)) return;
        var keep = int.TryParse(config["Backup:Keep"], out var k) ? k : 30;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                Directory.CreateDirectory(folder);
                var stamp = DateTime.Now.ToString("yyyyMMdd");
                var target = Path.Combine(folder, $"microlims-lite-{stamp}.db.gz");
                if (!File.Exists(target))
                {
                    using var scope = services.CreateScope();
                    var tempPath = Path.Combine(folder, $"microlims-lite-{stamp}.tmp.db");
                    if (File.Exists(tempPath)) File.Delete(tempPath);
                    Backup.WriteTo(scope.ServiceProvider.GetRequiredService<LabDbContext>(), tempPath);
                    using (var src = File.OpenRead(tempPath))
                    using (var dst = File.Create(target))
                    using (var gz = new GZipStream(dst, CompressionLevel.Optimal))
                        src.CopyTo(gz);
                    File.Delete(tempPath);
                    log.LogInformation("Daily backup written to {Target}", target);
                    foreach (var old in new DirectoryInfo(folder).GetFiles("microlims-lite-*.db.gz")
                                 .OrderByDescending(f => f.Name).Skip(keep))
                        old.Delete();
                }
            }
            catch (Exception ex)
            {
                log.LogError(ex, "Daily backup failed");
            }
            await Task.Delay(TimeSpan.FromHours(1), stoppingToken);
        }
    }
}

public static class Backup
{
    /// <summary>Consistent copy of the live SQLite database.</summary>
    public static void WriteTo(LabDbContext db, string path)
    {
        if (File.Exists(path)) File.Delete(path);
        db.Database.ExecuteSql($"VACUUM INTO {path}");
    }
}
