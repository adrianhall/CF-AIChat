import { describe, it, expect } from "vitest";
import { render, act } from "@testing-library/react";
import { ModelProvider, useModel } from "../../../src/app/providers/model";
import type { ModelId } from "../../../src/app/lib/thread-adapter";

function ModelConsumer({ onRender }: { onRender: (ctx: ReturnType<typeof useModel>) => void }) {
  const ctx = useModel();
  onRender(ctx);
  return null;
}

function renderWithModel(onRender: (ctx: ReturnType<typeof useModel>) => void) {
  return render(
    <ModelProvider>
      <ModelConsumer onRender={onRender} />
    </ModelProvider>,
  );
}

describe("ModelProvider", () => {
  it("defaults to dynamic/normal", () => {
    let model: ModelId | undefined;
    renderWithModel((ctx) => {
      model = ctx.model;
    });
    expect(model).toBe("dynamic/normal");
  });

  it("allows switching models", () => {
    let model: ModelId | undefined;
    let setModel: ((m: ModelId) => void) | undefined;

    renderWithModel((ctx) => {
      model = ctx.model;
      setModel = ctx.setModel;
    });

    act(() => setModel!("dynamic/fast"));
    expect(model).toBe("dynamic/fast");

    act(() => setModel!("dynamic/max"));
    expect(model).toBe("dynamic/max");
  });

  it("throws when useModel is used outside ModelProvider", () => {
    function Bad() {
      useModel();
      return null;
    }
    expect(() => render(<Bad />)).toThrow("useModel must be used within a ModelProvider");
  });
});
