namespace MicroLimsLite.Core;

/// <summary>Bad input from the user (HTTP 400).</summary>
public class ValidationException(string message) : Exception(message);

/// <summary>The user's role does not allow this (HTTP 403).</summary>
public class ForbiddenException(string message) : Exception(message);

/// <summary>Record not found (HTTP 404).</summary>
public class NotFoundException(string message) : Exception(message);

public record CurrentUser(string Username, UserRole Role)
{
    public bool IsSupervisor => Role == UserRole.Supervisor;
}
