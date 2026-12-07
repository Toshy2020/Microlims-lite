using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MicroLimsLite.Api.Migrations
{
    /// <inheritdoc />
    public partial class AfterCleaningMachineCodes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Code",
                table: "Locations",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Code",
                table: "Groups",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "DepartmentId",
                table: "Groups",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_Groups_DepartmentId",
                table: "Groups",
                column: "DepartmentId");

            migrationBuilder.AddForeignKey(
                name: "FK_Groups_Groups_DepartmentId",
                table: "Groups",
                column: "DepartmentId",
                principalTable: "Groups",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);

            // Parts that already have both a Swab and a Rinse row for the same test become one Swab+Rinse part;
            // parts with a single kind of row take that method. Nothing is deleted.
            migrationBuilder.Sql(@"
                UPDATE Locations SET SubType = 'Swab+Rinse'
                WHERE Category = 4 AND EXISTS (
                    SELECT 1 FROM Limits a JOIN Limits b ON b.LocationId = a.LocationId AND b.TestDefId = a.TestDefId
                    WHERE a.LocationId = Locations.Id AND a.SampleType = 'Swab' AND b.SampleType = 'Rinse');
                UPDATE Locations SET SubType = 'Swab'
                WHERE Category = 4 AND SubType = '' AND EXISTS (SELECT 1 FROM Limits WHERE LocationId = Locations.Id AND SampleType = 'Swab')
                  AND NOT EXISTS (SELECT 1 FROM Limits WHERE LocationId = Locations.Id AND SampleType = 'Rinse');
                UPDATE Locations SET SubType = 'Rinse'
                WHERE Category = 4 AND SubType = '' AND EXISTS (SELECT 1 FROM Limits WHERE LocationId = Locations.Id AND SampleType = 'Rinse')
                  AND NOT EXISTS (SELECT 1 FROM Limits WHERE LocationId = Locations.Id AND SampleType = 'Swab');");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Groups_Groups_DepartmentId",
                table: "Groups");

            migrationBuilder.DropIndex(
                name: "IX_Groups_DepartmentId",
                table: "Groups");

            migrationBuilder.DropColumn(
                name: "Code",
                table: "Locations");

            migrationBuilder.DropColumn(
                name: "Code",
                table: "Groups");

            migrationBuilder.DropColumn(
                name: "DepartmentId",
                table: "Groups");
        }
    }
}
