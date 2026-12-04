# Roister — Lead List Qualification

A scalable B2B lead list qualification and data-cleaning web application built with **Next.js (App Router, TypeScript)**, **Tailwind CSS**, **Drizzle ORM**, **Neon PostgreSQL**, and **Google Gemini**.

## Features

- **Campaign Management**: Create campaigns with a leads CSV and an ICP PDF, monitor live pipeline progress, view summary breakdowns, edit prompts & re-run, and export qualified leads.
- **Preprocessing**: Drops blank emails, malformed emails, and case-insensitive duplicate emails while recording any CSV parse errors without halting the import.
- **Auto-Generated & Editable Prompts**: Extracts text from the uploaded ICP PDF and generates tailored Company-Fit and Title-Fit prompts via Gemini. Prompts can be edited in the **Prompts** tab and re-run.
- **Two-Stage AI Qualification**:
  1. **Company Fit**: Evaluates company description, industry, tags, headcount, location, and products against the ICP.
  2. **Title Fit**: Evaluates only leads whose companies passed Company Fit.
- **Post-Fit Data Checks & Name Cleaning**:
  - Drops public/personal email providers (`gmail.com`, `yahoo.com`, `outlook.com`, etc.), except when the company domain matches the provider.
  - Verifies email domain matches company domain (allowing TLD variations such as `acme.io` vs `acme.com` and subdomains).
  - Cleans first names (strips prefixes `Dr`, `Prof`, `Professor`, `Mr`, `Mrs`, `Ms`, `Miss`, `Sir`, emojis/symbols; keeps only the first word when a prefix/symbol was removed and multiple words remain).
  - Cleans company names (removes legal suffixes like `Inc`, `LLC`, `Ltd`, `Pte Ltd`, `Co Ltd`, `LLP`, trailing headlines, and parenthetical acronyms).
- **CSV Export**: Downloads qualified leads with cleaned names and all original columns.

## Architecture & Scalability for Large Datasets

1. **Company Deduplication**: Leads are grouped by normalized company domain/name in the `companies` table so each unique company is scored by the LLM **only once**, regardless of how many contacts belong to it.
2. **Title Deduplication**: Unique `(title, seniority, department)` tuples are deduplicated within each scoring chunk before calling Gemini, drastically reducing LLM API calls.
3. **Batched Concurrent LLM Calls**: Companies (20/batch) and titles (40/batch) are scored using Gemini structured JSON output with 4-way concurrency and exponential-backoff retries.
4. **Chunked Bulk DB Inserts**: Leads and companies are inserted into Neon PostgreSQL in chunks of 400 rows.
5. **Resumable Step-by-Step Pipeline**: `POST /api/campaigns/[id]/step` processes one bounded chunk per request and persists progress to PostgreSQL, avoiding serverless function timeouts on Vercel even for 10,000–30,000+ leads.
6. **Indexed Server-Side Pagination**: The `leads` table is indexed on `(campaign_id, final_qualified)`, `(campaign_id, company_fit)`, `(campaign_id, title_fit)`, and `(campaign_id, preprocessing_status)` for fast filtering and pagination.

## Running Locally

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in your Neon `DATABASE_URL` and `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env.local
   ```

3. **Push the database schema to Neon**:
   ```bash
   npx drizzle-kit push
   ```

4. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

5. **Run unit tests**:
   ```bash
   npx vitest run
   ```

## Deploying to Vercel

1. Push the repository to GitHub.
2. Import the project in Vercel and add `DATABASE_URL` and `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) to Environment Variables.
3. Run `npx drizzle-kit push` against your production Neon database.
4. Deploy.
