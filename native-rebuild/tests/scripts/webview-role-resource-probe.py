"""Run the same-runtime WebView2 page probe and summarize steady role memory.

Only isolated profiles under build-artifacts are used. GPU utilization is the
busiest sampled engine per process, not whole-GPU utilization.
"""
import argparse
import datetime as dt
import json
import statistics
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
NATIVE = REPO / "build-artifacts" / "native-rebuild"
RELEASE = NATIVE / "release"
MIB = 1024 * 1024
MODES = ("blank", "about", "todo", "wallpaper")


def read_jsonl(path):
    if not path.is_file():
        return []
    with path.open(encoding="utf-8-sig") as stream:
        return [json.loads(line) for line in stream if line.strip()]


def stat(values, digits=2):
    values = [value for value in values if value is not None]
    if not values:
        return {"count": 0, "median": None, "min": None, "max": None}
    return {
        "count": len(values),
        "median": round(statistics.median(values), digits),
        "min": round(min(values), digits),
        "max": round(max(values), digits),
    }


def role_of(row):
    group = row.get("group")
    if group == "webview":
        return "webview." + (row.get("webviewRole") or "unknown")
    return {"shell": "shell", "wallpaper": "mpv"}.get(group, "other")


def summarize(samples, rows, phase):
    rows_by_sample = {}
    for row in rows:
        rows_by_sample.setdefault(row["sample"], []).append(row)
    steady = [
        sample for sample in samples
        if sample.get("phase") == "ready"
        and sample.get("phaseAgeMs") is not None
        and 3000 <= sample["phaseAgeMs"] <= int(phase.get("dwellMs", 12000))
    ]
    roles = {}
    for role in ("shell", "webview.browser", "webview.renderer", "webview.gpu", "webview.utility",
                 "webview.crashpad", "webview.unknown", "mpv", "other"):
        role_samples = []
        for sample in steady:
            members = [row for row in rows_by_sample.get(sample["sample"], []) if role_of(row) == role]
            if not members:
                continue

            def total(field, divisor=1):
                values = [row.get(field) for row in members]
                if any(value is None for value in values):
                    return None
                return sum(values) / divisor

            engine = [row.get("gpuBusiestEnginePercent") for row in members
                      if row.get("gpuBusiestEnginePercent") is not None]
            role_samples.append({
                "processCount": len(members),
                "privateCommitMiB": total("privateBytes", MIB),
                "privateWorkingSetMiB": total("privateWorkingSetBytes", MIB),
                "workingSetMiB": total("workingSetBytes", MIB),
                "cpuPercentOneCore": total("cpuPercent"),
                "gpuDedicatedMiB": total("gpuDedicatedBytes", MIB),
                "gpuSharedMiB": total("gpuSharedBytes", MIB),
                "gpuBusiestEnginePercent": max(engine) if engine else None,
            })
        if not role_samples:
            continue
        roles[role] = {
            "steadySamples": len(role_samples),
            "processCount": stat([row["processCount"] for row in role_samples], 1),
            "privateCommitMiB": stat([row["privateCommitMiB"] for row in role_samples]),
            "privateWorkingSetMiB": stat([row["privateWorkingSetMiB"] for row in role_samples]),
            "workingSetMiB": stat([row["workingSetMiB"] for row in role_samples]),
            "cpuPercentOneCore": stat([row["cpuPercentOneCore"] for row in role_samples]),
            "gpuDedicatedMiB": stat([row["gpuDedicatedMiB"] for row in role_samples]),
            "gpuSharedMiB": stat([row["gpuSharedMiB"] for row in role_samples]),
            "gpuBusiestEnginePercent": stat([row["gpuBusiestEnginePercent"] for row in role_samples]),
        }
    return {"steadySamples": len(steady), "roles": roles}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    parser.add_argument("--modes", nargs="+", choices=MODES, default=list(MODES))
    parser.add_argument("--release", type=Path, default=RELEASE)
    parser.add_argument("--ui", type=Path, help="staged ui directory; defaults to release/ui")
    args = parser.parse_args()
    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    output = (args.output or (NATIVE / f"webview-role-resource-{stamp}")).resolve()
    if output.exists():
        raise SystemExit(f"Output directory must be new: {output}")
    output.mkdir(parents=True)
    probe = args.release / "lume-webview-role-resource-probe.exe"
    ui = args.ui.resolve() if args.ui else args.release / "ui"
    fixture = HERE / "manager-resource-fixture.js"
    sampler = HERE / "measure-live-resources.ps1"
    for path in (probe, ui / "index.html", fixture, sampler):
        if not path.exists():
            raise SystemExit(f"Missing probe input: {path}")
    summary = {"startedUtc": dt.datetime.now(dt.timezone.utc).isoformat(), "ui": str(ui), "modes": {}}
    for mode in args.modes:
        mode_dir = output / mode
        mode_dir.mkdir()
        sampler_dir = mode_dir / "sampler"
        phase = mode_dir / "phase.json"
        probe_log = mode_dir / "probe.log"
        sampler_log = mode_dir / "sampler.log"
        command = [str(probe), str(ui), str(mode_dir / "profile"), str(phase), mode, str(fixture)]
        with probe_log.open("w", encoding="utf-8") as stream:
            process = subprocess.Popen(command, cwd=args.release, stdout=stream, stderr=subprocess.STDOUT)
            sampler_command = [
                "pwsh.exe", "-NoProfile", "-File", str(sampler),
                "-RootProcessId", str(process.pid), "-DurationSeconds", "45",
                "-SampleMilliseconds", "500", "-OutputDirectory", str(sampler_dir), "-PhaseFile", str(phase),
            ]
            with sampler_log.open("w", encoding="utf-8") as sampler_stream:
                try:
                    sampled = subprocess.run(sampler_command, stdout=sampler_stream, stderr=subprocess.STDOUT,
                                             timeout=55, check=False)
                except subprocess.TimeoutExpired:
                    process.kill()
                    raise
            try:
                probe_code = process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.kill()
                raise
        phase_value = json.loads(phase.read_text(encoding="utf-8")) if phase.exists() else {}
        log = probe_log.read_text(encoding="utf-8", errors="replace")
        version = next((line.split("=", 1)[1] for line in log.splitlines()
                        if line.startswith("BrowserVersion=")), None)
        entry = {
            "mode": mode, "probeExitCode": probe_code, "samplerExitCode": sampled.returncode,
            "probeReady": f"PAGE ready:{mode}" in log, "phase": phase_value,
            "browserVersion": version, "edgeWebView2Runtime": version,
        }
        if probe_code == 0 and sampled.returncode == 0 and phase_value.get("phase") == "complete":
            entry.update(summarize(read_jsonl(sampler_dir / "samples.jsonl"),
                                   read_jsonl(sampler_dir / "process-samples.jsonl"), phase_value))
        else:
            entry["error"] = "probe or sampler did not complete; see isolated logs"
        summary["modes"][mode] = entry
        print(f"{mode}: probe={probe_code} sampler={sampled.returncode} ready={entry['probeReady']} "
              f"steady={entry.get('steadySamples', 'n/a')} readyMs={phase_value.get('elapsedMs')}")
        if entry.get("error"):
            print(f"  {entry['error']}: {probe_log} / {sampler_log}", file=sys.stderr)
    summary["finishedUtc"] = dt.datetime.now(dt.timezone.utc).isoformat()
    (output / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"Artifacts: {output}")
    if any(item.get("error") for item in summary["modes"].values()):
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
