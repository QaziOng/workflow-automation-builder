import mongoose from "mongoose";

const companyMembershipSchema = new mongoose.Schema(
  {
    companyId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    teamId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CompanyTeam",
      default: null,
      required() {
        return this.role === "team_lead" || this.role === "worker";
      },
      validate: {
        validator() {
          return this.role !== "company_admin" || !this.teamId;
        },
        message: "Company Admin memberships cannot be assigned to a team",
      },
    },
    role: {
      type: String,
      enum: ["company_admin", "team_lead", "worker"],
      required: true,
    },
  },
  { timestamps: true },
);

companyMembershipSchema.index(
  { companyId: 1, userId: 1 },
  { unique: true, name: "unique_company_membership" },
);
companyMembershipSchema.index({ companyId: 1, teamId: 1 });

const CompanyMembership = mongoose.model(
  "CompanyMembership",
  companyMembershipSchema,
);

export default CompanyMembership;
