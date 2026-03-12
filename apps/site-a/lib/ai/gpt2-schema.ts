export const GPT2_TEST_SCHEMA = {
  name: "gpt2_test_output",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      contract_version: { type: "number" },
      agent: { type: "string" },
      content_request_id: { type: "string" },
      generated_at: { type: "string" },
      article: {
        type: "object",
        additionalProperties: false,
        properties: {
          title: { type: "string" },
          slug: { type: "string" },
          excerpt: { type: "string" },
          seo_title: { type: "string" },
          seo_description: { type: "string" },
          seo_keywords: {
            type: "array",
            items: { type: "string" },
          },
          target_locale: { type: "string" },
        },
        required: [
          "title",
          "slug",
          "excerpt",
          "seo_title",
          "seo_description",
          "seo_keywords",
          "target_locale",
        ],
      },
      body_structured: {
        type: "object",
        additionalProperties: false,
        properties: {
          schema_version: { type: "number" },
          layout_hint: { type: ["string", "null"] },
          blocks: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                type: { type: "string" },
                slot: { type: "string" },
                order: { type: "number" },
                data: {
                  type: "object",
                  additionalProperties: false,
                  properties: {},
                  required: [],
                },
              },
              required: ["id", "type", "slot", "order", "data"],
            },
          },
        },
        required: ["schema_version", "layout_hint", "blocks"],
      },
      image_plan: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            ref: { type: "string" },
            purpose: { type: "string" },
            description: { type: "string" },
          },
          required: ["ref", "purpose", "description"],
        },
      },
    },
    required: [
      "contract_version",
      "agent",
      "content_request_id",
      "generated_at",
      "article",
      "body_structured",
      "image_plan",
    ],
  },
} as const;