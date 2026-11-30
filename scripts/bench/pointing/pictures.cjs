// Encode the synthetic screens with the desktop helper's QA capture path.
const fs = require("node:fs");
const path = require("node:path");
const { app, nativeImage } = require("electron");
const { createQaScreen } = require("../../../apps/desktop/okfilow");

const fixtures = path.join(__dirname, "fixtures");
const [mode, output, widthArg = "512"] = process.argv.slice(2);
const width = Number(widthArg);

app.whenReady().then(() => {
  if (mode !== "encode" || !output || !Number.isInteger(width) || width <= 0) {
    throw Error("Use encode <output> <width>");
  }
  const capture = createQaScreen(fixtures, { nativeImage });
  const shots = Array.from({ length: capture.count }, () => {
    const { screens, images } = capture.capture(true, width);
    return { screens, image: images[0].split(",")[1] };
  });
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, `shots-${width}.json`), JSON.stringify(shots));
  app.exit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
