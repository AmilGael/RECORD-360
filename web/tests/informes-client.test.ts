import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserError } from "@/lib/errors/user-error";

const createMock = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", async (importActual) => {
  const actual = await importActual<typeof import("@anthropic-ai/sdk")>();
  class MockAnthropic {
    messages = { create: createMock };
  }
  Object.assign(MockAnthropic, actual.default);
  return { ...actual, default: MockAnthropic };
});

import {
  generateInformeContent,
  INFORME_MAX_TOKENS,
  INFORME_MODEL,
} from "@/lib/informes/client";

describe("generateInformeContent", () => {
  beforeEach(() => {
    createMock.mockReset();
  });

  it("returns the text block and passes model, thinking, effort, and an AbortSignal", async () => {
    createMock.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "# Resumen Ejecutivo\nTodo en orden." }],
    });

    const out = await generateInformeContent("sys prompt", "user prompt");
    expect(out).toBe("# Resumen Ejecutivo\nTodo en orden.");
    expect(createMock).toHaveBeenCalledTimes(1);
    const [body, options] = createMock.mock.calls[0];
    expect(body).toEqual({
      model: INFORME_MODEL,
      max_tokens: INFORME_MAX_TOKENS,
      thinking: { type: "between_tools" },
      output_config: { effort: "low" },
      system: "sys prompt",
      messages: [{ role: "user", content: "user prompt" }],
    });
    expect(options).toMatchObject({ signal: expect.any(AbortSignal) });
  });

  it("rejects with informeFailed when stop_reason is max_tokens", async () => {
    createMock.mockResolvedValue({
      stop_reason: "max_tokens",
      content: [{ type: "text", text: "# Resumen Ejecutivo\nTexto cortado..." }],
    });

    await expect(generateInformeContent("sys", "user")).rejects.toSatisfy(
      (e: unknown) => e instanceof UserError && e.key === "informeFailed",
    );
  });

  it("rejects with informeEmpty when stop_reason is refusal", async () => {
    createMock.mockResolvedValue({
      stop_reason: "refusal",
      content: [{ type: "text", text: "I cannot comply." }],
    });

    await expect(generateInformeContent("sys", "user")).rejects.toSatisfy(
      (e: unknown) => e instanceof UserError && e.key === "informeEmpty",
    );
  });

  it("rejects with informeEmpty when no non-whitespace text block is returned", async () => {
    createMock.mockResolvedValue({
      stop_reason: "end_turn",
      content: [{ type: "text", text: "   \n  " }],
    });

    await expect(generateInformeContent("sys", "user")).rejects.toSatisfy(
      (e: unknown) => e instanceof UserError && e.key === "informeEmpty",
    );
  });
});
