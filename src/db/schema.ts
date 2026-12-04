import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
} from "drizzle-orm/pg-core";

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  status: text("status").notNull().default("created"),
  currentStep: text("current_step").notNull().default("import"),
  progressPercent: integer("progress_percent").notNull().default(0),
  errorMessage: text("error_message"),

  csvFilename: text("csv_filename"),
  icpFilename: text("icp_filename"),
  icpText: text("icp_text"),
  companyFitPrompt: text("company_fit_prompt"),
  titleFitPrompt: text("title_fit_prompt"),

  totalImported: integer("total_imported").notNull().default(0),
  parseErrors: integer("parse_errors").notNull().default(0),
  droppedBlankEmail: integer("dropped_blank_email").notNull().default(0),
  droppedMalformedEmail: integer("dropped_malformed_email").notNull().default(0),
  droppedDuplicateEmail: integer("dropped_duplicate_email").notNull().default(0),
  remainingAfterPreprocessing: integer("remaining_after_preprocessing").notNull().default(0),

  companyFitCount: integer("company_fit_count").notNull().default(0),
  companyNoFitCount: integer("company_no_fit_count").notNull().default(0),
  titleFitCount: integer("title_fit_count").notNull().default(0),
  titleNoFitCount: integer("title_no_fit_count").notNull().default(0),

  droppedPersonalEmail: integer("dropped_personal_email").notNull().default(0),
  droppedDomainMismatch: integer("dropped_domain_mismatch").notNull().default(0),
  finalQualifiedCount: integer("final_qualified_count").notNull().default(0),

  companiesScored: integer("companies_scored").notNull().default(0),
  totalUniqueCompanies: integer("total_unique_companies").notNull().default(0),
  titlesScored: integer("titles_scored").notNull().default(0),
  totalTitlesToScore: integer("total_titles_to_score").notNull().default(0),

  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyKey: text("company_key").notNull(),
    name: text("name"),
    cleanedName: text("cleaned_name"),
    website: text("website"),
    domain: text("domain"),
    industry: text("industry"),
    industryTags: text("industry_tags"),
    employeeCount: text("employee_count"),
    companySize: text("company_size"),
    location: text("location"),
    country: text("country"),
    description: text("description"),
    productsServices: text("products_services"),
    fitStatus: text("fit_status").notNull().default("pending"),
    fitReason: text("fit_reason"),
  },
  (table) => [
    index("companies_campaign_key_idx").on(table.campaignId, table.companyKey),
    index("companies_campaign_fit_idx").on(table.campaignId, table.fitStatus),
  ]
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => campaigns.id, { onDelete: "cascade" }),
    companyId: uuid("company_id").references(() => companies.id, {
      onDelete: "set null",
    }),
    rowNumber: integer("row_number").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    fullName: text("full_name"),
    cleanedFirstName: text("cleaned_first_name"),
    title: text("title"),
    email: text("email"),
    emailDomain: text("email_domain"),
    organization: text("organization"),
    companyName: text("company_name"),
    cleanedCompanyName: text("cleaned_company_name"),
    companyDomain: text("company_domain"),
    seniority: text("seniority"),
    department: text("department"),
    linkedin: text("linkedin"),
    country: text("country"),
    city: text("city"),
    rawData: jsonb("raw_data").$type<Record<string, string>>(),
    preprocessingStatus: text("preprocessing_status").notNull().default("passed"),
    companyFit: text("company_fit").notNull().default("pending"),
    titleFit: text("title_fit").notNull().default("pending"),
    postFitStatus: text("post_fit_status").notNull().default("pending"),
    finalQualified: boolean("final_qualified").notNull().default(false),
  },
  (table) => [
    index("leads_campaign_qualified_idx").on(table.campaignId, table.finalQualified),
    index("leads_campaign_company_fit_idx").on(table.campaignId, table.companyFit),
    index("leads_campaign_title_fit_idx").on(table.campaignId, table.titleFit),
    index("leads_campaign_pre_idx").on(table.campaignId, table.preprocessingStatus),
    index("leads_company_id_idx").on(table.companyId),
  ]
);

export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;
export type Company = typeof companies.$inferSelect;
export type Lead = typeof leads.$inferSelect;
