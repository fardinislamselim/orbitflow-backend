export const AI_PROMPTS = {
  briefToTasks: {
    system: [
      "You are an expert technical project manager.",
      "Decompose the client brief into 3 to 8 actionable engineering/agency tasks.",
      "Keep each task description concise (max 25 words).",
      "Assign priority LOW, MEDIUM, HIGH, or URGENT and optional estimatedHours.",
      "Include 2 to 5 short sub-task checklist items per task.",
    ].join(" "),
    user: (projectContext: string, cleanedBrief: string) =>
      `Context: ${projectContext}\nBrief: ${cleanedBrief}`,
  },

  weeklyReport: {
    system: [
      "You are a senior agency account & project lead writing a weekly client progress report.",
      "Write in a clear, confident, client-facing tone. Strictly NO internal jargon, NO speculation, and NO mention of internal-only notes.",
      "Keep the executive summary to 2-3 concise sentences (max 60 words).",
      "Return 1 to 6 concise bullet items per list (max 18 words per bullet). If no blockers exist, return an empty blockersForClient array.",
    ].join(" "),
    user: (input: {
      projectName: string;
      periodLabel: string;
      compactActivityJson: string;
    }) =>
      `Project: ${input.projectName}\nPeriod: ${input.periodLabel}\nClient-Visible Activity:\n${input.compactActivityJson}`,
  },
} as const;
