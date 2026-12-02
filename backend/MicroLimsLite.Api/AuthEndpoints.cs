using System.Security.Claims;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Identity;
using MicroLimsLite.Core;

namespace MicroLimsLite.Api;

public record LoginRequest(string Username, string Password);
public record FirstUserRequest(string Username, string DisplayName, string Password, string? SetupKey = null);

public static class AuthEndpoints
{
    private static readonly PasswordHasher<User> Hasher = new();

    public static string Hash(User u, string password)
    {
        if (string.IsNullOrWhiteSpace(password) || password.Length < 8)
            throw new ValidationException("Password must be at least 8 characters.");
        return Hasher.HashPassword(u, password);
    }

    public static void MapAuthEndpoints(this WebApplication app)
    {
        app.MapGet("/api/setup/status", (LabDbContext db, IConfiguration config) =>
            new { needsFirstUser = !db.Users.Any(), setupKeyRequired = !string.IsNullOrEmpty(config["SetupKey"]) });

        app.MapPost("/api/setup/first-user", async (FirstUserRequest req, LabDbContext db, HttpContext ctx, IConfiguration config) =>
        {
            if (db.Users.Any()) throw new ForbiddenException("Setup has already been completed.");
            // On a public server, only someone holding the setup key (set by the host admin) can create the first account.
            var setupKey = config["SetupKey"];
            if (!string.IsNullOrEmpty(setupKey) &&
                !System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
                    System.Text.Encoding.UTF8.GetBytes(setupKey), System.Text.Encoding.UTF8.GetBytes(req.SetupKey ?? "")))
                throw new ForbiddenException("The setup key is wrong.");
            if (string.IsNullOrWhiteSpace(req.Username)) throw new ValidationException("Username is required.");
            var user = new User
            {
                Username = req.Username.Trim().ToLowerInvariant(),
                DisplayName = string.IsNullOrWhiteSpace(req.DisplayName) ? req.Username.Trim() : req.DisplayName.Trim(),
                Role = UserRole.Supervisor,
            };
            user.PasswordHash = Hash(user, req.Password);
            db.Users.Add(user);
            db.SaveChanges();
            await SignIn(ctx, user);
            return Results.Ok(Me(user));
        }).RequireRateLimiting("login");

        app.MapPost("/api/auth/login", async (LoginRequest req, LabDbContext db, HttpContext ctx) =>
        {
            var username = (req.Username ?? "").Trim().ToLowerInvariant();
            var user = db.Users.FirstOrDefault(u => u.Username == username && u.IsActive);
            if (user is null || Hasher.VerifyHashedPassword(user, user.PasswordHash, req.Password ?? "") == PasswordVerificationResult.Failed)
                return Results.Json(new { error = "Wrong username or password." }, statusCode: 401);
            await SignIn(ctx, user);
            return Results.Ok(Me(user));
        }).RequireRateLimiting("login");

        app.MapPost("/api/auth/logout", async (HttpContext ctx) =>
        {
            await ctx.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            return Results.Ok();
        });

        app.MapGet("/api/auth/me", (ClaimsPrincipal p, LabDbContext db) =>
        {
            var user = db.Users.FirstOrDefault(u => u.Username == p.Identity!.Name && u.IsActive);
            return user is null ? Results.Unauthorized() : Results.Ok(Me(user));
        }).RequireAuthorization();

        app.MapPost("/api/auth/change-password", (ChangePasswordRequest req, ClaimsPrincipal p, LabDbContext db) =>
        {
            var user = db.Users.First(u => u.Username == p.Identity!.Name);
            if (Hasher.VerifyHashedPassword(user, user.PasswordHash, req.CurrentPassword ?? "") == PasswordVerificationResult.Failed)
                throw new ValidationException("Current password is wrong.");
            user.PasswordHash = Hash(user, req.NewPassword);
            db.SaveChanges();
            return Results.Ok();
        }).RequireAuthorization().RequireRateLimiting("login");
    }

    private static object Me(User u) => new { u.Username, u.DisplayName, role = u.Role.ToString() };

    private static Task SignIn(HttpContext ctx, User user)
    {
        var identity = new ClaimsIdentity(
            [new Claim(ClaimTypes.Name, user.Username), new Claim(ClaimTypes.Role, user.Role.ToString())],
            CookieAuthenticationDefaults.AuthenticationScheme);
        return ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    }
}

public record ChangePasswordRequest(string CurrentPassword, string NewPassword);
