using MicroLimsLite.Core;

namespace MicroLimsLite.Tests;

public class ResultEvaluatorTests
{
    [Theory]
    [InlineData("12", 12, "12")]
    [InlineData(" 0 ", 0, "0")]
    [InlineData("1,000", 1000, "1000")]
    [InlineData("<1", 0, "<1")]
    [InlineData("< 10", 0, "<10")]
    [InlineData("12.5", 12.5, "12.5")]
    public void ParseCount_Valid(string raw, double expected, string normalized)
    {
        var v = ResultValueParser.Parse(raw, ResultKind.Count);
        Assert.Equal((decimal)expected, v.Numeric);
        Assert.False(v.IsTntc);
        Assert.Equal(normalized, v.Normalized);
    }

    [Theory]
    [InlineData("TNTC")]
    [InlineData("tntc")]
    public void ParseCount_Tntc(string raw)
    {
        var v = ResultValueParser.Parse(raw, ResultKind.Count);
        Assert.True(v.IsTntc);
        Assert.Null(v.Numeric);
        Assert.Equal("TNTC", v.Normalized);
    }

    [Theory]
    [InlineData("")]
    [InlineData("   ")]
    [InlineData("abc")]
    [InlineData("-5")]
    [InlineData("<")]
    [InlineData("Absent")]
    public void ParseCount_Invalid_Throws(string raw) =>
        Assert.Throws<ArgumentException>(() => ResultValueParser.Parse(raw, ResultKind.Count));

    [Theory]
    [InlineData("Absent", false)]
    [InlineData("absent", false)]
    [InlineData("A", false)]
    [InlineData("Not detected", false)]
    [InlineData("Present", true)]
    [InlineData("P", true)]
    [InlineData("Detected", true)]
    public void ParsePresence_Valid(string raw, bool present)
    {
        var v = ResultValueParser.Parse(raw, ResultKind.PresenceAbsence);
        Assert.Equal(present, v.Present);
        Assert.Equal(present ? "Present" : "Absent", v.Normalized);
    }

    [Theory]
    [InlineData("12")]
    [InlineData("")]
    public void ParsePresence_Invalid_Throws(string raw) =>
        Assert.Throws<ArgumentException>(() => ResultValueParser.Parse(raw, ResultKind.PresenceAbsence));

    [Fact]
    public void Count_LessThan_EvaluatedAsZero()
    {
        var v = ResultValueParser.Parse("<1", ResultKind.Count);
        Assert.Equal(ResultStatus.WithinLimits, ResultEvaluator.Evaluate(v, ResultKind.Count, "50", "70", "100"));
    }

    [Fact]
    public void Count_Tntc_IsAction()
    {
        var v = ResultValueParser.Parse("TNTC", ResultKind.Count);
        Assert.Equal(ResultStatus.ActionLimitExceeded, ResultEvaluator.Evaluate(v, ResultKind.Count, "50", "70", ""));
        Assert.Equal(ResultStatus.ActionLimitExceeded, ResultEvaluator.Evaluate(v, ResultKind.Count, "", "", ""));
    }

    [Fact]
    public void Count_UsesCopiedTieredLogic()
    {
        Assert.Equal(ResultStatus.AlertLimitExceeded,
            ResultEvaluator.Evaluate(ResultValueParser.Parse("60", ResultKind.Count), ResultKind.Count, "50", "70", "100"));
        Assert.Equal(ResultStatus.OutOfSpecification,
            ResultEvaluator.Evaluate(ResultValueParser.Parse("101", ResultKind.Count), ResultKind.Count, "50", "70", "100"));
        Assert.Equal(ResultStatus.LimitsNotConfigured,
            ResultEvaluator.Evaluate(ResultValueParser.Parse("5", ResultKind.Count), ResultKind.Count, "", null, " "));
    }

    [Theory]
    [InlineData("Present", "Absent", ResultStatus.OutOfSpecification)]
    [InlineData("Absent", "Absent", ResultStatus.WithinLimits)]
    [InlineData("Absent", "Absent in 10 g", ResultStatus.WithinLimits)]
    [InlineData("Present", "Absent in 1 g", ResultStatus.OutOfSpecification)]
    [InlineData("Present", "", ResultStatus.LimitsNotConfigured)]
    [InlineData("Absent", null, ResultStatus.LimitsNotConfigured)]
    public void Presence_Evaluation(string raw, string? spec, ResultStatus expected)
    {
        var v = ResultValueParser.Parse(raw, ResultKind.PresenceAbsence);
        Assert.Equal(expected, ResultEvaluator.Evaluate(v, ResultKind.PresenceAbsence, null, null, spec));
    }
}
