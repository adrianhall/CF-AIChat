const SENTENCES = [
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit.",
  "Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris.",
  "Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore.",
  "Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia.",
  "Nulla facilisi morbi tempus iaculis urna id volutpat lacus laoreet.",
  "Vitae congue eu consequat ac felis donec et odio pellentesque.",
  "Amet consectetur adipiscing elit pellentesque habitant morbi tristique senectus.",
  "Feugiat in ante metus dictum at tempor commodo ullamcorper.",
  "Pellentesque habitant morbi tristique senectus et netus et malesuada fames.",
  "Risus ultricies tristique nulla aliquet enim tortor at auctor urna.",
  "Turpis egestas integer eget aliquet nibh praesent tristique magna sit.",
  "Viverra accumsan in nisl nisi scelerisque eu ultrices vitae auctor.",
  "Eget nunc lobortis mattis aliquam faucibus purus in massa tempor.",
  "Ultrices sagittis orci a scelerisque purus semper eget duis at.",
  "Neque ornare aenean euismod elementum nisi quis eleifend quam adipiscing.",
  "Nec feugiat in fermentum posuere urna nec tincidunt praesent semper.",
  "Gravida cum sociis natoque penatibus et magnis dis parturient montes.",
  "Consectetur adipiscing elit duis tristique sollicitudin nibh sit amet commodo.",
  "Faucibus nisl tincidunt eget nullam non nisi est sit amet.",
];

/**
 * Generate a fake assistant response of 3–6 lorem-ipsum sentences.
 */
export function generateFakeResponse(): string {
  const count = 3 + Math.floor(Math.random() * 4); // 3..6
  const selected: string[] = [];
  const pool = [...SENTENCES];
  for (let i = 0; i < count && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    selected.push(pool.splice(idx, 1)[0]);
  }
  return selected.join(" ");
}

/**
 * Estimate token count from text. Roughly 1.3 tokens per word.
 */
export function estimateTokens(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.round(words * 1.3);
}

/**
 * Estimate fake cost in USD based on token counts.
 * Uses rates: $0.000003/prompt token, $0.000004/completion token.
 */
export function estimateCost(promptTokens: number, completionTokens: number): number {
  return promptTokens * 0.000003 + completionTokens * 0.000004;
}
