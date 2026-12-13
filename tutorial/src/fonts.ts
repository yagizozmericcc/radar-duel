import { continueRender, delayRender, staticFile } from "remotion";

// Same faces as the game (see frontend/index.html), bundled locally so renders are deterministic.
const FACES: [string, string, FontFaceDescriptors][] = [
  ["Archivo", "Archivo-800-900.woff2", { weight: "800 900", stretch: "125%" }],
  ["Chakra Petch", "ChakraPetch-600.woff2", { weight: "600" }],
  ["Chakra Petch", "ChakraPetch-700.woff2", { weight: "700" }],
  ["Inter", "Inter-400-700.woff2", { weight: "400 700" }],
];

const handle = delayRender("Loading fonts");
Promise.all(
  FACES.map(([family, file, desc]) => {
    const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)}) format("woff2")`, desc);
    (document.fonts as unknown as Set<FontFace>).add(face);
    return face.load();
  }),
)
  .then(() => continueRender(handle))
  .catch((e) => {
    console.error(e);
    continueRender(handle);
  });
