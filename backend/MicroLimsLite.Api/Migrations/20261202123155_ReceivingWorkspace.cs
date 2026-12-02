using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MicroLimsLite.Api.Migrations
{
    /// <inheritdoc />
    public partial class ReceivingWorkspace : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CauseOfTesting",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "CleaningTechniques",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "ControlNumber",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<DateTime>(
                name: "ExpDate",
                table: "Samples",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<DateTime>(
                name: "MfgDate",
                table: "Samples",
                type: "TEXT",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PreviousBatch",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "PreviousProduct",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "ProductionStage",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "Quantity",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SampledBy",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<int>(
                name: "Status",
                table: "Samples",
                type: "INTEGER",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "VoidReason",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<double>(
                name: "MinSampleQuantity",
                table: "Items",
                type: "REAL",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "MinSampleQuantityUnit",
                table: "Items",
                type: "TEXT",
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateTable(
                name: "Lookups",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    ListKey = table.Column<string>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    SortOrder = table.Column<int>(type: "INTEGER", nullable: false),
                    IsActive = table.Column<bool>(type: "INTEGER", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Lookups", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "SampleEvents",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    SampleId = table.Column<int>(type: "INTEGER", nullable: false),
                    At = table.Column<DateTime>(type: "TEXT", nullable: false),
                    By = table.Column<string>(type: "TEXT", nullable: false),
                    Action = table.Column<string>(type: "TEXT", nullable: false),
                    Details = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SampleEvents", x => x.Id);
                    table.ForeignKey(
                        name: "FK_SampleEvents_Samples_SampleId",
                        column: x => x.SampleId,
                        principalTable: "Samples",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Samples_Status",
                table: "Samples",
                column: "Status");

            migrationBuilder.CreateIndex(
                name: "IX_Lookups_ListKey_Name",
                table: "Lookups",
                columns: new[] { "ListKey", "Name" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SampleEvents_SampleId",
                table: "SampleEvents",
                column: "SampleId");
        
            // Existing samples were entered in one step, so every one already has all its results:
            // all reviewed -> Reviewed (3), otherwise ResultsComplete (2). ReviewState: Entered 0, Reviewed 1.
            migrationBuilder.Sql(@"UPDATE ""Samples"" SET ""Status"" = CASE
                WHEN NOT EXISTS (SELECT 1 FROM ""Results"" r WHERE r.""SampleId"" = ""Samples"".""Id"" AND r.""ReviewState"" <> 1) THEN 3
                ELSE 2 END;");
            migrationBuilder.Sql(@"UPDATE ""Samples"" SET ""CauseOfTesting"" = 'Routine' WHERE ""CauseOfTesting"" = '';");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Lookups");

            migrationBuilder.DropTable(
                name: "SampleEvents");

            migrationBuilder.DropIndex(
                name: "IX_Samples_Status",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "CauseOfTesting",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "CleaningTechniques",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "ControlNumber",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "ExpDate",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "MfgDate",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "PreviousBatch",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "PreviousProduct",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "ProductionStage",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "Quantity",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "SampledBy",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "Status",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "VoidReason",
                table: "Samples");

            migrationBuilder.DropColumn(
                name: "MinSampleQuantity",
                table: "Items");

            migrationBuilder.DropColumn(
                name: "MinSampleQuantityUnit",
                table: "Items");
        }
    }
}
