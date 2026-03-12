export const GPT1_TEST_SCHEMA = {
  name: "gpt1_test_output",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      contract_version: { type: "number" },
      agent: { type: "string" },
      content_request_id: { type: "string" },
      generated_at: { type: "string" },
      brief: {
        type: "object",
        additionalProperties: false,
        properties: {
          summary: { type: "string" },
        },
        required: ["summary"],
      },
      sources: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string" },
            url: { type: "string" },
          },
          required: ["title", "url"],
        },
      },
      claims: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            claim_text: { type: "string" },
            status: { type: "string" },
          },
          required: ["claim_text", "status"],
        },
      },
      handoff: {
        type: "object",
        additionalProperties: false,
        properties: {
          article_objective: { type: "string" },
        },
        required: ["article_objective"],
      },
    },
    required: [
      "contract_version",
      "agent",
      "content_request_id",
      "generated_at",
      "brief",
      "sources",
      "claims",
      "handoff",
    ],
  },
} as const;