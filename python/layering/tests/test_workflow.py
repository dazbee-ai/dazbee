"""The layer split's ComfyUI graph: each split draws a seed of its own unless one is given."""

from workflow import SEEDS, layer_split_graph


def seed_of(graph: dict) -> int:
    return graph["sampled"]["inputs"]["seed"]


def test_each_split_draws_a_seed_of_its_own():
    seeds = {
        seed_of(layer_split_graph("in.png", 512, 512, "Decompose this image into 3 layers.", None)) for _ in range(20)
    }
    assert len(seeds) > 1
    assert all(0 <= seed < SEEDS for seed in seeds)


def test_a_given_seed_is_kept():
    assert seed_of(layer_split_graph("in.png", 512, 512, "Decompose this image into 3 layers.", None, seed=7)) == 7
