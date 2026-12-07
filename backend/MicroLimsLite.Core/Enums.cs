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
    PackagingMaterial,
}

/// <summary>State of one test result. Pending = received, no result yet.</summary>
public enum ReviewState { Entered, Reviewed, Pending }

/// <summary>Sample lifecycle (receiving / workspace concept from the full MicroLIMS, without testing workflows).</summary>
public enum SampleStatus { Received, InTesting, ResultsComplete, Reviewed, Void, NeedsPreparation }

public static class StorageConditions
{
    public const string Refrigerator = "Refrigerator";
    public const string RoomTemperature = "RoomTemperature";
}

public static class LookupLists
{
    public const string Sampler = "Sampler";
    public const string CauseOfTesting = "CauseOfTesting";
    public const string ProductionStage = "ProductionStage";
    public const string CleaningTechnique = "CleaningTechnique";
    public const string Unit = "Unit";
    public const string SamplingMethod = "SamplingMethod";

    public static readonly IReadOnlyList<string> All = [Sampler, CauseOfTesting, ProductionStage, CleaningTechnique, Unit, SamplingMethod];
}

public enum UserRole { Analyst, Supervisor }

public static class Categories
{
    public static bool UsesItem(SampleCategory c) => c is SampleCategory.FinishedProduct or SampleCategory.RawMaterial or SampleCategory.PackagingMaterial;
    public static bool UsesLocation(SampleCategory c) => !UsesItem(c);

    public static string Prefix(SampleCategory c) => c switch
    {
        SampleCategory.FinishedProduct => "FP",
        SampleCategory.RawMaterial => "RM",
        SampleCategory.Water => "W",
        SampleCategory.EnvironmentalMonitoring => "EM",
        SampleCategory.AfterCleaning => "AC",
        SampleCategory.PackagingMaterial => "PM",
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
