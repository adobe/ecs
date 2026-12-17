// © 2026 Adobe. MIT License. See /LICENSE for details.
import "@fontsource/inter/400.css";
import "@fontsource/inter/400-italic.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/600-italic.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import { beforeAll } from "vitest";

// The browser tests lay maps out in fonts they bring, so a map's layout, and the crossings its links make, are the same
// on every machine, whatever its system fonts.
beforeAll(async () => {
    document.documentElement.style.setProperty("--map-sans", "Inter");
    document.documentElement.style.setProperty("--map-mono", "'JetBrains Mono'");
    const fonts = ["13px Inter", "italic 13px Inter", "600 13px Inter", "italic 600 13px Inter", "700 13px Inter", "12px 'JetBrains Mono'", "600 12px 'JetBrains Mono'"];
    await Promise.all(fonts.map(font => document.fonts.load(font)));
    const missing = fonts.filter(font => !document.fonts.check(font));
    if (missing.length > 0) throw new Error(`The browser tests' fonts didn't load: ${missing.join(", ")}.`);
});
