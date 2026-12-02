namespace MicroLimsLite.Core;

// Values and numbering copied from Toshy2020/MicroLIMS Domain/Enums/ResultStatus (subset used here).
public enum ResultStatus
{
    WithinLimits = 1,
    AlertLimitExceeded,
    ActionLimitExceeded,
    OutOfSpecification,
    LimitsNotConfigured,
}

public enum ResultKind { Count, PresenceAbsence }

public enum SampleCategory
{
    FinishedProduct,
    RawMaterial,
    Water,
    EnvironmentalMonitoring,
    AfterCleaning,
}

public enum ReviewState { Entered, Reviewed }

public enum UserRole { Analyst, Supervisor }

public static class Categories
{
    public static bool UsesItem(SampleCategory c) => c is SampleCategory.FinishedProduct or SampleCategory.RawMaterial;
    public static bool UsesLocation(SampleCategory c) => !UsesItem(c);

    public static string Prefix(SampleCategory c) => c switch
    {
        SampleCategory.FinishedProduct => "FP",
        SampleCategory.RawMaterial => "RM",
        SampleCategory.Water => "W",
        SampleCategory.EnvironmentalMonitoring => "EM",
        SampleCategory.AfterCleaning => "AC",
        _ => "S",
    };
}

// EM sample types, copied from Toshy2020/MicroLIMS Domain/Entities/RoomTestTypes.cs
public static class EmSampleTypes
{
    public const string PassiveAirSample = "PassiveAirSample";
    public const string SurfaceAirSample = "SurfaceAirSample";
    public const string ActiveAirSample = "ActiveAirSample";
    public const string CompressedAir = "CompressedAir";
    public const string Drains = "Drains";

    public static readonly IReadOnlyList<string> All =
        [PassiveAirSample, SurfaceAirSample, ActiveAirSample, CompressedAir, Drains];
}
