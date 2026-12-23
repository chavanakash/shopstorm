import unittest
from datetime import datetime, timedelta, timezone

from node_autoscaler import decide

NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)


def node(name, added=False):
    labels = {"pool": "apps", **({"autoscaled": "true"} if added else {})}
    return {"metadata": {"name": name, "labels": labels, "creationTimestamp": name}, "status": {"allocatable": {"cpu": "800m"}}}


def pod(on=None, waiting=0, reason="0/3 nodes: Insufficient cpu"):
    p = {"spec": {"containers": [{"resources": {"requests": {"cpu": "100m"}}}]}, "status": {"phase": "Running"}}
    if on:
        p["spec"]["nodeName"] = on
    else:
        since = (NOW - timedelta(seconds=waiting)).strftime("%Y-%m-%dT%H:%M:%SZ")
        p["status"] = {"phase": "Pending", "conditions": [{"type": "PodScheduled", "reason": "Unschedulable", "message": reason, "lastTransitionTime": since}]}
    return p


class DecideTest(unittest.TestCase):
    def check(self, nodes, pods, want):
        self.assertEqual(decide(nodes, pods, NOW, 2, 4)[0], want)

    def test_adds_when_pods_wait_for_capacity(self):
        self.check([node("a"), node("b")], [pod(waiting=30)], "add")

    def test_ignores_brief_or_unrelated_waits(self):
        self.check([node("a"), node("b")], [pod(waiting=2)], "keep")
        self.check([node("a"), node("b")], [pod(waiting=60, reason="node affinity mismatch")], "keep")

    def test_respects_the_maximum(self):
        self.check([node(n) for n in "abcd"], [pod(waiting=30)], "full")

    def test_removes_only_added_nodes_that_are_not_needed(self):
        nodes = [node("a"), node("b"), node("c", added=True)]
        self.assertEqual(decide(nodes, [pod("a")] * 10, NOW, 2, 4), ("remove", "c"))
        self.check(nodes, [pod("a")] * 14, "keep")
        self.check([node("a"), node("b"), node("c")], [pod("a")], "keep")


if __name__ == "__main__":
    unittest.main()
