// lib/companies/logo-validation.test.ts
import { LOGO_MAX_BYTES, sanitizeSvg, validateLogoUpload } from "@/lib/companies/logo-validation";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#123"/></svg>`;

describe("validateLogoUpload", () => {
  it("accepts a PNG and returns a data URI", () => {
    const r = validateLogoUpload(PNG);
    expect(r).toMatchObject({ ok: true, mime: "image/png", size: PNG.length });
    expect(r.ok && r.dataUri.startsWith("data:image/png;base64,")).toBe(true);
  });

  it("accepts a JPEG", () => {
    expect(validateLogoUpload(JPEG)).toMatchObject({ ok: true, mime: "image/jpeg" });
  });

  it("accepts a clean SVG (with an XML prolog)", () => {
    const r = validateLogoUpload(Buffer.from(`<?xml version="1.0"?>\n${SVG}`));
    expect(r).toMatchObject({ ok: true, mime: "image/svg+xml" });
  });

  it("sniffs by magic bytes", () => {
    expect(validateLogoUpload(Buffer.from("GIF89a....."))).toEqual({ ok: false, code: "unsupportedType" });
    expect(validateLogoUpload(Buffer.from("MZ executable"))).toEqual({ ok: false, code: "unsupportedType" });
    expect(validateLogoUpload(Buffer.from("<html><body>hi</body></html>"))).toEqual({ ok: false, code: "unsupportedType" });
  });

  it("rejects empty and oversized files", () => {
    expect(validateLogoUpload(Buffer.alloc(0))).toEqual({ ok: false, code: "empty" });
    const big = Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES)]);
    expect(validateLogoUpload(big)).toEqual({ ok: false, code: "tooLarge" });
  });

  it("accepts exactly the size cap", () => {
    const exact = Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES - PNG.length)]);
    expect(validateLogoUpload(exact).ok).toBe(true);
  });

  const malicious: Array<[string, string]> = [
    ["script element", `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`],
    ["uppercase SCRIPT", `<svg xmlns="http://www.w3.org/2000/svg"><SCRIPT>alert(1)</SCRIPT></svg>`],
    ["foreignObject", `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>`],
    ["onload attribute", `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>`],
    ["onclick with spaces", `<svg xmlns="http://www.w3.org/2000/svg"><rect onclick = 'x()'/></svg>`],
    ["javascript: href", `<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>`],
    ["obfuscated javascript:", `<svg xmlns="http://www.w3.org/2000/svg"><a href="java&#x73;cript:alert(1)"><rect/></a></svg>`],
    ["external href", `<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/x.png"/></svg>`],
    ["external xlink:href", `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="//evil.example/x.svg#a"/></svg>`],
    ["data: href", `<svg xmlns="http://www.w3.org/2000/svg"><image href="data:text/html;base64,PHNjcmlwdD4="/></svg>`],
    ["DOCTYPE / entities", `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg">&x;</svg>`],
    ["css @import", `<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(https://evil.example/a.css);</style></svg>`],
    ["external url() in style attr", `<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.example/x)"/></svg>`],
    ["iframe", `<svg xmlns="http://www.w3.org/2000/svg"><iframe src="x"/></svg>`],
    ["set to javascript", `<svg xmlns="http://www.w3.org/2000/svg"><a><set attributeName="href" to="javascript:alert(1)"/></a></svg>`],
  ];

  it.each(malicious)("rejects malicious SVG: %s", (_name, svg) => {
    expect(validateLogoUpload(Buffer.from(svg))).toEqual({ ok: false, code: "unsafeSvg" });
  });

  it("allows internal fragment references", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs><g id="a"><rect/></g></defs><use xlink:href="#a"/><use href="#a"/></svg>`;
    expect(validateLogoUpload(Buffer.from(svg)).ok).toBe(true);
  });

  it("rejects an svg with no closing root", () => {
    expect(validateLogoUpload(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"><rect>`))).toEqual({ ok: false, code: "unsafeSvg" });
  });
});

describe("sanitizeSvg", () => {
  it("returns null for unsafe input and the text for safe input", () => {
    expect(sanitizeSvg("<svg><script/></svg>")).toBeNull();
    expect(sanitizeSvg(SVG)).toBe(SVG);
  });
});
