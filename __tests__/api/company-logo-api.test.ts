// __tests__/api/company-logo-api.test.ts
jest.mock("@/lib/api/session", () => ({
  requireSession: jest.fn(),
  unauthorizedResponse: () => Response.json({ error: "Unauthorized" }, { status: 401 }),
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
}));
jest.mock("@/lib/companies/logo-service", () => ({
  getCompanyLogo: jest.fn(),
  setCompanyLogo: jest.fn(),
  clearCompanyLogo: jest.fn(),
}));

import { DELETE, GET, POST } from "@/app/api/company/logo+api";
import { requireSession } from "@/lib/api/session";
import { LOGO_MAX_BYTES } from "@/lib/companies/logo-validation";
import { clearCompanyLogo, getCompanyLogo, setCompanyLogo } from "@/lib/companies/logo-service";

const mockSession = requireSession as jest.Mock;
const mockGet = getCompanyLogo as jest.Mock;
const mockSet = setCompanyLogo as jest.Mock;
const mockClear = clearCompanyLogo as jest.Mock;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);

function req(method: string, body?: unknown, raw?: string) {
  return new Request("http://localhost/api/company/logo", {
    method,
    headers: { "Content-Type": "application/json" },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
}

describe("/api/company/logo", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSession.mockResolvedValue({ user: { id: "user-1" } });
    mockSet.mockResolvedValue(true);
    mockClear.mockResolvedValue(true);
    mockGet.mockResolvedValue(null);
  });

  it("401 without a session, for every method", async () => {
    mockSession.mockResolvedValue(null);
    expect((await GET(req("GET"))).status).toBe(401);
    expect((await POST(req("POST", { base64: PNG.toString("base64") }))).status).toBe(401);
    expect((await DELETE(req("DELETE"))).status).toBe(401);
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockClear).not.toHaveBeenCalled();
  });

  it("POST stores a valid PNG scoped to the session user", async () => {
    const res = await POST(req("POST", { base64: PNG.toString("base64") }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.logo).toMatchObject({ mime: "image/png", size: PNG.length });
    expect(body.logo.dataUri).toMatch(/^data:image\/png;base64,/);
    expect(mockSet).toHaveBeenCalledWith("user-1", expect.stringMatching(/^data:image\/png;base64,/));
  });

  it("POST accepts a data URI string as well", async () => {
    const res = await POST(req("POST", { base64: `data:image/png;base64,${PNG.toString("base64")}` }));
    expect(res.status).toBe(200);
  });

  it("POST 413 when the file is over 500 KB (checked on decoded bytes)", async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(LOGO_MAX_BYTES)]);
    const res = await POST(req("POST", { base64: big.toString("base64") }));
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe("tooLarge");
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("POST 413 on an absurd Content-Length before parsing", async () => {
    const r = new Request("http://localhost/api/company/logo", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(50 * 1024 * 1024) },
      body: "{}",
    });
    expect((await POST(r)).status).toBe(413);
  });

  it("POST 415 for an unsupported type, whatever the client declares", async () => {
    const res = await POST(req("POST", { base64: Buffer.from("GIF89a....").toString("base64"), mime: "image/png" }));
    expect(res.status).toBe(415);
    expect((await res.json()).code).toBe("unsupportedType");
  });

  it("POST 415 for a malicious SVG", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`;
    const res = await POST(req("POST", { base64: Buffer.from(svg).toString("base64") }));
    expect(res.status).toBe(415);
    expect((await res.json()).code).toBe("unsafeSvg");
    expect(mockSet).not.toHaveBeenCalled();
  });

  it("POST 400 for a missing / malformed body", async () => {
    expect((await POST(req("POST", undefined, "not json"))).status).toBe(400);
    expect((await POST(req("POST", {}))).status).toBe(400);
    expect((await POST(req("POST", { base64: "" }))).status).toBe(400);
  });

  it("POST 409 when there is no company profile yet", async () => {
    mockSet.mockResolvedValue(false);
    const res = await POST(req("POST", { base64: PNG.toString("base64") }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("companyRequired");
  });

  it("GET returns the stored logo or null", async () => {
    expect(await (await GET(req("GET"))).json()).toEqual({ logo: null });
    mockGet.mockResolvedValue({ dataUri: "data:image/png;base64,AAAA", mime: "image/png", size: 3 });
    expect((await (await GET(req("GET"))).json()).logo.mime).toBe("image/png");
  });

  it("DELETE removes the logo", async () => {
    const res = await DELETE(req("DELETE"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ logo: null });
    expect(mockClear).toHaveBeenCalledWith("user-1");
  });
});
