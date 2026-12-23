#!/usr/bin/env python3
"""A small cluster autoscaler for k3d.

Cloud autoscalers create virtual machines; there is no cloud here, so this
creates k3d nodes instead, using the same rules:
  * add a node when pods cannot be scheduled for lack of CPU or memory
  * remove an added node when its pods would fit on the remaining nodes
Only nodes labelled autoscaled=true are ever removed.
"""
import argparse
import json
import subprocess
import time
from datetime import datetime, timezone

PENDING_SECONDS = 10     # ignore pods that are merely starting
IDLE_CHECKS = 9          # consecutive idle checks before removing a node
HEADROOM = 0.8           # after removal, stay below 80% of requested CPU


def log(message):
    print(f"{datetime.now():%H:%M:%S} [node-autoscaler] {message}", flush=True)


def run(*cmd, timeout=180):
    return subprocess.run(cmd, check=True, capture_output=True, text=True, timeout=timeout).stdout


def kube(*args):
    return json.loads(run("kubectl", "get", *args, "-o", "json"))["items"]


def milli(cpu):
    return int(cpu[:-1]) if cpu.endswith("m") else int(float(cpu) * 1000)


def pod_cpu(pod):
    return sum(milli(c.get("resources", {}).get("requests", {}).get("cpu", "0")) for c in pod["spec"]["containers"])


def is_unschedulable(pod, now):
    if pod["status"].get("phase") != "Pending" or pod["spec"].get("nodeName"):
        return False
    for c in pod["status"].get("conditions", []):
        if c["type"] == "PodScheduled" and c.get("reason") == "Unschedulable":
            since = datetime.fromisoformat(c["lastTransitionTime"].replace("Z", "+00:00"))
            return "Insufficient" in c.get("message", "") and (now - since).total_seconds() >= PENDING_SECONDS
    return False


def decide(nodes, pods, now, min_nodes, max_nodes):
    """Returns ("add", None), ("remove", node name) or ("keep", None)."""
    if any(is_unschedulable(p, now) for p in pods):
        return ("add", None) if len(nodes) < max_nodes else ("full", None)
    added = [n for n in nodes if n["metadata"]["labels"].get("autoscaled") == "true"]
    if len(nodes) <= min_nodes or not added:
        return "keep", None
    victim = max(added, key=lambda n: n["metadata"]["creationTimestamp"])
    names = {n["metadata"]["name"] for n in nodes}
    active = [p for p in pods if p["status"].get("phase") in ("Pending", "Running")]
    requested = sum(pod_cpu(p) for p in active if p["spec"].get("nodeName") in names or not p["spec"].get("nodeName"))
    remaining = sum(milli(n["status"]["allocatable"]["cpu"]) for n in nodes if n is not victim)
    return ("remove", victim["metadata"]["name"]) if requested <= remaining * HEADROOM else ("keep", None)


def add_node(args):
    name = f"burst-{int(time.time())}"
    log(f"pods are waiting for capacity: adding node {name}")
    run("k3d", "node", "create", name, "--cluster", args.cluster, "--role", "agent",
        "--k3s-arg", args.kubelet_arg, "--k3s-node-label", "pool=apps",
        "--k3s-node-label", "autoscaled=true", "--wait", "--timeout", "150s")
    log(f"node {name} joined")


def remove_node(name, namespace):
    log(f"capacity is no longer needed: draining {name}")
    run("kubectl", "cordon", name)
    # A service with a single pod would go down if that pod were evicted, so
    # roll it first: the replacement starts elsewhere before the old one stops.
    pods = kube("pods", "-n", namespace, "--field-selector", f"spec.nodeName={name}")
    owners = {p["metadata"]["labels"].get("app.kubernetes.io/name") for p in pods}
    for d in kube("deployments", "-n", namespace):
        if d["metadata"]["name"] in owners and d["spec"].get("replicas") == 1:
            run("kubectl", "-n", namespace, "rollout", "restart", f"deployment/{d['metadata']['name']}")
            run("kubectl", "-n", namespace, "rollout", "status", f"deployment/{d['metadata']['name']}", "--timeout=120s")
    run("kubectl", "drain", name, "--ignore-daemonsets", "--delete-emptydir-data", "--timeout=120s")
    run("kubectl", "delete", "node", name)
    run("k3d", "node", "delete", name)
    log(f"node {name} removed")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cluster", required=True)
    parser.add_argument("--kubelet-arg", required=True)
    parser.add_argument("--namespace", default="shop")
    parser.add_argument("--min", type=int, default=2)
    parser.add_argument("--max", type=int, default=4)
    parser.add_argument("--interval", type=int, default=10)
    args = parser.parse_args()

    log(f"watching: {args.min} to {args.max} worker nodes")
    idle, was_full = 0, False
    while True:
        try:
            action, name = decide(kube("nodes", "-l", "pool=apps"), kube("pods", "-n", args.namespace),
                                  datetime.now(timezone.utc), args.min, args.max)
            idle = idle + 1 if action == "remove" else 0
            if action == "full" and not was_full:
                log(f"pods are waiting, but the limit of {args.max} worker nodes is reached")
            was_full = action == "full"
            if action == "add":
                add_node(args)
            elif action == "remove" and idle >= IDLE_CHECKS:
                remove_node(name, args.namespace)
                idle = 0
        except subprocess.CalledProcessError as e:
            log(f"command failed: {(e.stderr or '').strip()[-300:]}")
        except subprocess.TimeoutExpired as e:
            log(f"command timed out: {e.cmd[0]}")
        time.sleep(args.interval)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
