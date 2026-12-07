namespace MicroLimsLite.Core;

public class User
{
    public int Id { get; set; }
    public string Username { get; set; } = "";
    public string DisplayName { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public UserRole Role { get; set; }
    public bool IsActive { get; set; } = true;
}

public class TestDef
{
    public int Id { get; set; }
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public ResultKind Kind { get; set; }
    public string Unit { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

/// <summary>Finished product or raw material.</summary>
public class Item
{
    public int Id { get; set; }
    public SampleCategory Category { get; set; }
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";
    public string SopNumber { get; set; } = "";
    public string Supplier { get; set; } = "";
    public decimal? MinSampleQuantity { get; set; }
    public string MinSampleQuantityUnit { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

/// <summary>Entry in a supervisor-managed dropdown list (see <see cref="LookupLists"/>).</summary>
public class LookupItem
{
    public int Id { get; set; }
    public string ListKey { get; set; } = "";
    public string Name { get; set; } = "";
    public int SortOrder { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Water point (Group = location/system, Name = point code),
/// EM room (Group = department, Name = room, Grade, Positions = sampling positions) or
/// After-cleaning machine part (Group = machine, Name = part, SubType = Swab/Rinse).
/// </summary>
public class Location
{
    public int Id { get; set; }
    public SampleCategory Category { get; set; }
    /// <summary>Name of the group (kept in step with <see cref="GroupRef"/>, for display and filtering).</summary>
    public string Group { get; set; } = "";
    public int? GroupId { get; set; }
    public LocationGroup? GroupRef { get; set; }
    public string Name { get; set; } = "";
    /// <summary>Water: where the point is (MicroLIMS WaterSamplingPoint.Location).</summary>
    public string Description { get; set; } = "";
    /// <summary>After Cleaning: the part method, "Swab", "Rinse" or "Swab+Rinse" (see <see cref="PartMethods"/>).</summary>
    public string SubType { get; set; } = "";
    /// <summary>After Cleaning: part code printed on the cleaning record (e.g. "08"). May be empty.</summary>
    public string Code { get; set; } = "";
    public string Grade { get; set; } = "";
    /// <summary>EM: "Room" or "LAF" (MicroLIMS RoomKind); an LAF sits in a parent room.</summary>
    public string Kind { get; set; } = "";
    public int? ParentId { get; set; }
    public string Positions { get; set; } = ""; // comma-separated
    public bool IsActive { get; set; } = true;
}

/// <summary>
/// Water system, EM department or after-cleaning machine (MicroLIMS WaterDepartment / Department / Machine).
/// One monitoring sample is received per group and covers the locations chosen at preparation.
/// </summary>
public class LocationGroup
{
    public int Id { get; set; }
    public SampleCategory Category { get; set; }
    public string Name { get; set; } = "";
    /// <summary>EM department class (e.g. D).</summary>
    public string Grade { get; set; } = "";
    /// <summary>After Cleaning: machine / equipment code (e.g. COM-F-OS-D-20-203). May be empty.</summary>
    public string Code { get; set; } = "";
    /// <summary>After Cleaning: the EM department (another group of category EnvironmentalMonitoring) the machine belongs to.</summary>
    public int? DepartmentId { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>Alert / Action / Spec limits for a test on an item or a location.</summary>
public class LimitConfig
{
    public int Id { get; set; }
    public int TestDefId { get; set; }
    public TestDef? TestDef { get; set; }
    public int? ItemId { get; set; }
    public Item? Item { get; set; }
    public int? LocationId { get; set; }
    public Location? Location { get; set; }
    public string SampleType { get; set; } = ""; // EM sample type when relevant
    /// <summary>EM: how many sampling locations (plates) this test has in the room; their readings are averaged.</summary>
    public int? SamplingPoints { get; set; }
    public string Alert { get; set; } = "";
    public string Action { get; set; } = "";
    public string Spec { get; set; } = "";
    public string Unit { get; set; } = "";
    public bool IsActive { get; set; } = true;
}

public class Organism
{
    public int Id { get; set; }
    public string ScientificName { get; set; } = "";
    public string AtccNumber { get; set; } = "";
    public string CommonName { get; set; } = "";
}

public class Sample
{
    public int Id { get; set; }
    public string SampleNo { get; set; } = "";
    public SampleCategory Category { get; set; }
    public int? ItemId { get; set; }
    public Item? Item { get; set; }
    public int? LocationId { get; set; }
    public Location? Location { get; set; }
    public string BatchLot { get; set; } = "";
    public string Supplier { get; set; } = "";
    public string SamplingPosition { get; set; } = "";
    /// <summary>Water: how the sample was taken (lookup list SamplingMethod).</summary>
    public string SamplingMethod { get; set; } = "";
    public string SampleType { get; set; } = "";
    public DateTime SampledAt { get; set; }
    public DateTime? CleaningDate { get; set; }
    public string Comments { get; set; } = "";
    /// <summary>Received by.</summary>
    public string CreatedBy { get; set; } = "";
    /// <summary>Received at.</summary>
    public DateTime CreatedAt { get; set; }
    public SampleStatus Status { get; set; }
    /// <summary>Water system / EM department / machine of a monitoring sample.</summary>
    public int? GroupId { get; set; }
    public LocationGroup? GroupRef { get; set; }
    /// <summary>False until the locations are chosen (MicroLIMS "needs preparation").</summary>
    public bool Prepared { get; set; } = true;
    /// <summary>Water: "Refrigerator" or "RoomTemperature".</summary>
    public string StorageCondition { get; set; } = "";
    public int? StorageHours { get; set; }
    public string ControlNumber { get; set; } = "";
    public string CauseOfTesting { get; set; } = "";
    public string ProductionStage { get; set; } = "";
    public string SampledBy { get; set; } = "";
    public string Quantity { get; set; } = "";
    public DateTime? MfgDate { get; set; }
    public DateTime? ExpDate { get; set; }
    public string PreviousProduct { get; set; } = "";
    public string PreviousBatch { get; set; } = "";
    public string CleaningTechniques { get; set; } = "";
    public string VoidReason { get; set; } = "";
    public List<TestResult> Results { get; set; } = new();
    public List<SampleEvent> Events { get; set; } = new();
}

public class SampleEvent
{
    public int Id { get; set; }
    public int SampleId { get; set; }
    public DateTime At { get; set; }
    public string By { get; set; } = "";
    public string Action { get; set; } = "";
    public string Details { get; set; } = "";
}

public class TestResult
{
    public int Id { get; set; }
    public int SampleId { get; set; }
    public Sample? Sample { get; set; }
    public int TestDefId { get; set; }
    public TestDef? TestDef { get; set; }
    /// <summary>Monitoring location (water point, room / LAF, machine part) this result is for.</summary>
    public int? LocationId { get; set; }
    public Location? Location { get; set; }
    /// <summary>The configuration (limits row) chosen at preparation.</summary>
    public int? LimitConfigId { get; set; }
    public string SampleType { get; set; } = "";
    /// <summary>Plate readings, ";"-separated, whose average is the result.</summary>
    public string Readings { get; set; } = "";
    public string RawValue { get; set; } = "";
    public decimal? NumericValue { get; set; }
    public bool? IsPresent { get; set; }
    public bool IsTntc { get; set; }
    public ResultStatus Status { get; set; }
    public string AlertLimit { get; set; } = "";
    public string ActionLimit { get; set; } = "";
    public string SpecLimit { get; set; } = "";
    public string Unit { get; set; } = "";
    public DateTime? TestDate { get; set; }
    public DateTime? ReadDate { get; set; }
    public string OrganismText { get; set; } = "";
    public string Analyst { get; set; } = "";
    public DateTime EnteredAt { get; set; }
    public ReviewState ReviewState { get; set; }
    public string ReviewedBy { get; set; } = "";
    public DateTime? ReviewedAt { get; set; }
    public List<ResultHistory> History { get; set; } = new();
}

public class ResultHistory
{
    public int Id { get; set; }
    public int TestResultId { get; set; }
    public DateTime At { get; set; }
    public string By { get; set; } = "";
    public string Action { get; set; } = "";
    public string Field { get; set; } = "";
    public string OldValue { get; set; } = "";
    public string NewValue { get; set; } = "";
    public string Reason { get; set; } = "";
}

public class SavedReport
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string DefinitionJson { get; set; } = "{}";
    public string CreatedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}
