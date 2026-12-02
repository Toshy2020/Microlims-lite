using System.Globalization;
using System.Text.RegularExpressions;

namespace MicroLimsLite.Core;

public sealed record ParsedResultValue(decimal? Numeric, bool? Present, bool IsTntc, string Normalized);

public static partial class ResultValueParser
{
    [GeneratedRegex(@"^<\s*(\d+(?:\.\d+)?)$")]
    private static partial Regex LessThanRegex();

    private static readonly string[] AbsentWords = ["absent", "a", "not detected", "nd", "negative", "-ve"];
    private static readonly string[] PresentWords = ["present", "p", "detected", "positive", "+ve"];

    /// <summary>Parses an analyst-entered result. Throws <see cref="ArgumentException"/> when invalid.</summary>
    public static ParsedResultValue Parse(string? raw, ResultKind kind)
    {
        var text = (raw ?? string.Empty).Trim();
        if (text.Length == 0)
            throw new ArgumentException("A result value is required.");

        if (kind == ResultKind.PresenceAbsence)
        {
            var lower = text.ToLowerInvariant();
            if (AbsentWords.Contains(lower)) return new(null, false, false, "Absent");
            if (PresentWords.Contains(lower)) return new(null, true, false, "Present");
            throw new ArgumentException($"'{text}' is not a valid result. Enter Absent or Present.");
        }

        if (text.Equals("TNTC", StringComparison.OrdinalIgnoreCase))
            return new(null, null, true, "TNTC");

        var lt = LessThanRegex().Match(text);
        if (lt.Success)
            return new(0m, null, false, "<" + lt.Groups[1].Value);

        if (decimal.TryParse(text, NumberStyles.AllowDecimalPoint | NumberStyles.AllowThousands,
                CultureInfo.InvariantCulture, out var value))
            return new(value, null, false, value.ToString(CultureInfo.InvariantCulture));

        throw new ArgumentException($"'{text}' is not a valid count. Enter a number, '<1' style value or TNTC.");
    }
}

public static class ResultEvaluator
{
    public static ResultStatus Evaluate(ParsedResultValue value, ResultKind kind, string? alert, string? action, string? spec)
    {
        if (kind == ResultKind.PresenceAbsence)
        {
            if (string.IsNullOrWhiteSpace(spec)) return ResultStatus.LimitsNotConfigured;
            var expectsAbsent = spec.Trim().StartsWith("absent", StringComparison.OrdinalIgnoreCase)
                                || spec.Trim().StartsWith("not detected", StringComparison.OrdinalIgnoreCase);
            if (!expectsAbsent) return ResultStatus.LimitsNotConfigured;
            return value.Present == true ? ResultStatus.OutOfSpecification : ResultStatus.WithinLimits;
        }

        if (value.IsTntc) return ResultStatus.ActionLimitExceeded;
        return SpecLimitParser.CompareAgainstLimits(value.Numeric ?? 0m, alert, action, spec);
    }
}
