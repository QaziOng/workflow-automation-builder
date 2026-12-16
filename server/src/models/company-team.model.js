import mongoose from "mongoose";

const companyTeamSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
  },
  { timestamps: true },
);

companyTeamSchema.index(
  { companyId: 1, name: 1 },
  { unique: true, name: "unique_company_team_name" },
);

const CompanyTeam = mongoose.model("CompanyTeam", companyTeamSchema);

export default CompanyTeam;
