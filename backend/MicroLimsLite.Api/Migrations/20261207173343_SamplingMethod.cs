using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MicroLimsLite.Api.Migrations
{
    /// <inheritdoc />
    public partial class SamplingMethod : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SamplingMethod",
                table: "Samples",
                type: "TEXT",
                nullable: false,
                defaultValue: "");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SamplingMethod",
                table: "Samples");
        }
    }
}
