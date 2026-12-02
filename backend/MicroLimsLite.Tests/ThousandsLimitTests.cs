using MicroLimsLite.Core;

namespace MicroLimsLite.Tests;

public class ThousandsLimitTests
{
    [Theory]
    [InlineData("NMT 1,000", null, 1000)]
    [InlineData("NLT 1,000", 1000, null)]
    [InlineData("1,000 CFU/g", null, 1000)]
    public void Parse_ThousandsSeparators(string input, object? min, object? max)
    {
        var r = SpecLimitParser.Parse(input);
        Assert.Equal(min is null ? null : Convert.ToDecimal(min), r.Min);
        Assert.Equal(max is null ? null : Convert.ToDecimal(max), r.Max);
    }
}
