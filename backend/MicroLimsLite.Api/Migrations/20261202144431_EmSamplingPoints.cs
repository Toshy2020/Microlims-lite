using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace MicroLimsLite.Api.Migrations
{
    /// <inheritdoc />
    public partial class EmSamplingPoints : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "SamplingPoints",
                table: "Limits",
                type: "INTEGER",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SamplingPoints",
                table: "Limits");
        }
    }
}
