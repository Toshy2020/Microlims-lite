using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MicroLimsLite.Api.Migrations
{
    /// <inheritdoc />
    public partial class MonitoringLocations : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "GroupId",
                table: "Samples",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Prepared",
                table: "Samples",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "StorageCondition",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "StorageHours",
                table: "Samples",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "LimitConfigId",
                table: "Results",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "LocationId",
                table: "Results",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Readings",
                table: "Results",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SampleType",
                table: "Results",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Description",
                table: "Locations",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "GroupId",
                table: "Locations",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Kind",
                table: "Locations",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "ParentId",
                table: "Locations",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "Groups",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    Category = table.Column<int>(type: "INTEGER", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    Grade = table.Column<string>(type: "TEXT", nullable: false),
                    IsActive = table.Column<bool>(type: "INTEGER", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Groups", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Samples_GroupId",
                table: "Samples",
                column: "GroupId");

            migrationBuilder.CreateIndex(
                name: "IX_Results_LocationId",
                table: "Results",
                column: "LocationId");

            migrationBuilder.CreateIndex(
                name: "IX_Locations_GroupId",
                table: "Locations",
                column: "GroupId");

            migrationBuilder.CreateIndex(
                name: "IX_Groups_Category_Name",
                table: "Groups",
                columns: new[] { "Category", "Name" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_Locations_Groups_GroupId",
                table: "Locations",
                column: "GroupId",
                principalTable: "Groups",
                principalColumn: "Id");

            migrationBuilder.AddForeignKey(
                name: "FK_Results_Locations_LocationId",
                table: "Results",
                column: "LocationId",
                principalTable: "Locations",
                principalColumn: "Id");

            migrationBuilder.AddForeignKey(
                name: "FK_Samples_Groups_GroupId",
                table: "Samples",
                column: "GroupId",
                principalTable: "Groups",
                principalColumn: "Id");
        
            // ---- Move existing data into the MicroLIMS structure (Category: Water 2, EM 3, After Cleaning 4).
            // Water points all go into one water system; their old group text becomes the point's description.
            migrationBuilder.Sql(@"UPDATE ""Locations"" SET ""Description"" = ""Group"", ""Group"" = 'Water system' WHERE ""Category"" = 2;");
            migrationBuilder.Sql(@"UPDATE ""Locations"" SET ""Group"" = 'Other' WHERE ""Category"" IN (3, 4) AND ""Group"" = '';");
            migrationBuilder.Sql(@"UPDATE ""Locations"" SET ""Kind"" = 'Room' WHERE ""Category"" = 3;");
            migrationBuilder.Sql(@"INSERT INTO ""Groups"" (""Category"", ""Name"", ""Grade"", ""IsActive"")
                SELECT DISTINCT ""Category"", ""Group"", '', 1 FROM ""Locations"" WHERE ""Category"" IN (2, 3, 4);");
            migrationBuilder.Sql(@"UPDATE ""Locations"" SET ""GroupId"" =
                (SELECT g.""Id"" FROM ""Groups"" g WHERE g.""Category"" = ""Locations"".""Category"" AND g.""Name"" = ""Locations"".""Group"")
                WHERE ""Category"" IN (2, 3, 4);");
            // Existing samples were complete when entered: prepared, one location each.
            migrationBuilder.Sql(@"UPDATE ""Samples"" SET ""Prepared"" = 1;");
            migrationBuilder.Sql(@"UPDATE ""Samples"" SET ""GroupId"" =
                (SELECT l.""GroupId"" FROM ""Locations"" l WHERE l.""Id"" = ""Samples"".""LocationId"") WHERE ""LocationId"" IS NOT NULL;");
            migrationBuilder.Sql(@"UPDATE ""Results"" SET
                ""LocationId"" = (SELECT s.""LocationId"" FROM ""Samples"" s WHERE s.""Id"" = ""Results"".""SampleId""),
                ""SampleType"" = (SELECT s.""SampleType"" FROM ""Samples"" s WHERE s.""Id"" = ""Results"".""SampleId"")
                WHERE ""SampleId"" IN (SELECT ""Id"" FROM ""Samples"" WHERE ""LocationId"" IS NOT NULL);");
            // Link each moved result to its location's configuration (limits, sample type → default unit).
            migrationBuilder.Sql(@"UPDATE ""Results"" SET ""LimitConfigId"" =
                (SELECT l.""Id"" FROM ""Limits"" l WHERE l.""LocationId"" = ""Results"".""LocationId"" AND l.""TestDefId"" = ""Results"".""TestDefId""
                 ORDER BY (l.""SampleType"" = ""Results"".""SampleType"") DESC, l.""Id"" LIMIT 1)
                WHERE ""LocationId"" IS NOT NULL;");
            migrationBuilder.Sql(@"UPDATE ""Results"" SET ""SampleType"" =
                (SELECT l.""SampleType"" FROM ""Limits"" l WHERE l.""Id"" = ""Results"".""LimitConfigId"")
                WHERE ""LimitConfigId"" IS NOT NULL AND ""SampleType"" = '';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Locations_Groups_GroupId",
                table: "Locations");

            migrationBuilder.DropForeignKey(
                name: "FK_Results_Locations_LocationId",
                table: "Results");

            migrationBuilder.DropForeignKey(
                name: "FK_Samples_Groups_GroupId",
                table: "Samples");

            migrationBuilder.DropTable(
                name: "Groups");

            migrationBuilder.DropIndex(
                name: "IX_Samples_GroupId",
                table: "Samples");

            migrationBuilder.DropIndex(
                name: "IX_Results_LocationId",
                table: "Results");

            migrationBuilder.DropIndex(
                name: "IX_Locations_GroupId",
                table: "Locations");

            migrationBuilder.DropColumn(
                name: "GroupId",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "Prepared",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "StorageCondition",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "StorageHours",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "LimitConfigId",
                table: "Results");

            migrationBuilder.DropColumn(
                name: "LocationId",
                table: "Results");

            migrationBuilder.DropColumn(
                name: "Readings",
                table: "Results");

            migrationBuilder.DropColumn(
                name: "SampleType",
                table: "Results");

            migrationBuilder.DropColumn(
                name: "Description",
                table: "Locations");

            migrationBuilder.DropColumn(
                name: "GroupId",
                table: "Locations");

            migrationBuilder.DropColumn(
                name: "Kind",
                table: "Locations");

            migrationBuilder.DropColumn(
                name: "ParentId",
                table: "Locations");
        }
    }
}
