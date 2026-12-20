import { chmod } from "node:fs/promises";
import ffprobe from "@ffprobe-installer/ffprobe";

// The binary package ships Linux ffprobe as 0744. Deployment installs as root,
// but the worker runs as its dedicated service user. Grant read/execute only;
// keep ownership and all write permissions unchanged.
if (process.platform !== "win32") await chmod(ffprobe.path, 0o755);
