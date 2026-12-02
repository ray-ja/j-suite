// node android/junk/publish.js <j-suite root>  — copy the signed release APK into <root>/android-dist/ (gitignored)
// and write the self-update feed app.json {versionCode, versionName, url, sha256}. The server serves both at
// /junk/app.apk and /junk/app.json; tablets running an older versionCode install it on their next daily check.
// Build first: (cd android/junk && ./gradlew assembleRelease)  — signing key lives in ~/.junk-android/.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const root = path.resolve(process.argv[2] || path.join(__dirname, "..", ".."));
const apk = path.join(__dirname, "app", "build", "outputs", "apk", "release", "app-release.apk");
const meta = path.join(path.dirname(apk), "output-metadata.json");
if (!fs.existsSync(apk)) { console.error("no release APK: run ./gradlew assembleRelease first"); process.exit(1); }
const el = (JSON.parse(fs.readFileSync(meta, "utf8")).elements || [])[0] || {};
const dist = path.join(root, "android-dist");
fs.mkdirSync(dist, { recursive: true });
const buf = fs.readFileSync(apk);
fs.writeFileSync(path.join(dist, "app.apk.tmp"), buf); fs.renameSync(path.join(dist, "app.apk.tmp"), path.join(dist, "app.apk"));
const feed = { versionCode: el.versionCode || 0, versionName: el.versionName || "", url: "/junk/app.apk", sha256: crypto.createHash("sha256").update(buf).digest("hex"), size: buf.length, publishedAt: new Date().toISOString() };
fs.writeFileSync(path.join(dist, "app.json"), JSON.stringify(feed, null, 1));
console.log("published v" + feed.versionName + " (" + feed.versionCode + ") " + buf.length + " bytes → " + dist);
