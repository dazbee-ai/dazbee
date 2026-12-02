"""The split pieces of a drawn test ad: `make_pieces`, and the app's `cut_pieces` around it.

The ad and the split layers a split model would give for it are drawn here, so no picture file is kept: a gradient
backdrop, a pill with a label of small bars on it, a headline of bars, a turned bar, and a grainy disc as a
cut-out. Each layer is blurred a little, as the split model's are, and the disc is a little darker in its layer
than in the picture. The cut-out's layer hides a copy of the pill behind the pill itself, and the shapes' layer
holds a stray patch that is in no part's box and not in the picture.
"""

import base64
import io
import json
import urllib.error
from types import SimpleNamespace

import cv2
import numpy as np
import pytest
from PIL import Image

import app
import pieces
from contract import Layer, LayerSplitResult, Part, Pieces
from pieces import make_pieces
from pieces.edges import read_edges
from pieces.soft import solve_soft

SIZE = 512
# The grid a planned part's box is given on.
GRID = 1000
# How far the split model's layers are blurred, in pixels.
BLUR = 1.2
# How much darker than the picture the cut-out's layer draws the disc (0 to 1).
DRIFT = 0.06
PILL = (300, 105, 460, 155)
STRIPE_ANGLE = 20.0
DISC_CENTRE, DISC_RADIUS = (150, 350), 100
# The stray patch in the shapes' layer: (left, top, right, bottom).
STRAY = (420, 440, 490, 480)
# The parts in front of the backdrop, front to back: id, kind, split layer, colour.
FRONT = (
    ("headline", "text", 1, (0.05, 0.1, 0.3)),
    ("label", "text", 1, (1.0, 1.0, 1.0)),
    ("pill", "shape", 2, (0.1, 0.35, 0.9)),
    ("stripe", "graphic", 2, (0.9, 0.3, 0.2)),
    ("disc", "cutout", 3, None),
)
LAYERS = 4
# The tilted sticker's angle, and how many letters each of its lines has.
STICKER_ANGLE = -14.0
STICKER_LINES = {"first": 12, "second": 14, "third": 10}


@pytest.fixture(scope="module")
def ad() -> SimpleNamespace:
    """The drawn ad: its picture, its planned parts, its split layers, and each part's mask as it was drawn."""
    return draw_ad()


@pytest.fixture(scope="module")
def made(ad) -> dict:
    return make_pieces(ad.picture, ad.parts, ad.layers)


def test_every_part_has_a_piece_of_its_own_with_the_backdrop_last(ad, made):
    items = made["items"]
    assert [item["part"] for item in items[:-1]] == ["headline", "label", "pill", "stripe", "disc"]
    assert items[-1]["part"] == "backdrop"
    assert (made["width"], made["height"]) == (SIZE, SIZE)
    assert made["stuck"] == []
    planned = {part["id"]: part for part in ad.parts}
    for item in items:
        part = planned[item["part"]]
        assert (item["kind"], item["layer"]) == (part["kind"], part["layer"])
        assert near(place(item), bounds(ad.masks[item["part"]] > 0.5), 6), item["part"]


def test_a_piece_is_cropped_to_what_it_shows(made):
    for item in made["items"]:
        alpha = pixels_of(item)[..., 3]
        assert alpha.shape == (item["height"], item["width"])
        for side in (alpha[0], alpha[-1], alpha[:, 0], alpha[:, -1]):
            assert side.max() >= 8, item["part"]


def test_the_pieces_are_ten_times_closer_to_the_picture_than_the_layers(ad, made):
    target = np.asarray(ad.picture).astype(np.float32) / 255
    stacked = np.zeros_like(target)
    for layer in reversed(ad.layers):
        stacked = layer[..., :3] * layer[..., 3:4] + stacked * (1 - layer[..., 3:4])
    assert made["closeness"]["off"] < percent_off(stacked, target) / 10


def test_closeness_is_measured_on_the_pieces_as_returned(ad, made):
    target = np.asarray(ad.picture).astype(np.float32) / 255
    stacked = np.zeros_like(target)
    for item in reversed(made["items"]):
        rgba = pixels_of(item).astype(np.float32) / 255
        rows, cols = slice(item["y"], item["y"] + item["height"]), slice(item["x"], item["x"] + item["width"])
        stacked[rows, cols] = rgba[..., :3] * rgba[..., 3:4] + stacked[rows, cols] * (1 - rgba[..., 3:4])
    difference = np.abs(stacked - target).max(axis=2) * 255
    assert made["closeness"] == {
        "mean": round(float(difference.mean()), 3),
        "off": round(percent_off(stacked, target), 2),
    }


def test_the_turned_bar_knows_its_angle(made):
    turned = piece_of(made, "stripe")["turned"]
    assert turned["angle"] == pytest.approx(STRIPE_ANGLE, abs=1.5)
    assert turned["width"] > 3 * turned["height"]


def test_upright_pieces_have_no_angle_and_the_backdrop_no_turned_box(made):
    for part in ("headline", "label", "pill", "disc"):
        assert piece_of(made, part)["turned"]["angle"] == 0
    assert piece_of(made, "backdrop")["turned"] is None


def test_the_disc_is_cut_to_the_disc(made):
    (x, y), radius = DISC_CENTRE, DISC_RADIUS
    assert near(place(piece_of(made, "disc")), (x - radius, y - radius, x + radius, y + radius), 6)


def test_the_hidden_copy_of_the_pill_is_in_no_other_piece(made):
    for item in made["items"]:
        # The label is drawn on the pill and the backdrop lies behind it: both are solid in its box by the drawing.
        if item["part"] not in ("pill", "label", "backdrop"):
            assert solid_pixels(item, PILL) == 0, item["part"]


def test_the_stray_patch_outside_every_box_is_in_no_piece(made):
    for item in made["items"]:
        if item["part"] != "backdrop":
            assert solid_pixels(item, STRAY) == 0, item["part"]


def test_each_line_of_a_tilted_sticker_keeps_its_own_letters():
    sticker = draw_sticker()
    made = make_pieces(sticker.picture, sticker.parts, sticker.layers)
    for line in STICKER_LINES:
        # Each line's box, upright, holds letters of the lines next to it.
        assert near(place(piece_of(made, line)), bounds(sticker.masks[line] > 0.5), 3), line
        assert piece_of(made, line)["turned"]["angle"] == pytest.approx(STICKER_ANGLE, abs=1.5)


def test_two_tilted_texts_side_by_side_are_not_taken_for_one_line():
    sticker = draw_sticker(side_by_side=True)
    made = make_pieces(sticker.picture, sticker.parts, sticker.layers)
    for text in ("left", "right"):
        assert near(place(piece_of(made, text)), bounds(sticker.masks[text] > 0.5), 3), text


def test_small_print_far_from_a_text_is_in_no_text_piece():
    drawn = draw_small_print()
    made = make_pieces(drawn.picture, drawn.parts, drawn.layers)
    assert near(place(piece_of(made, "headline")), bounds(drawn.masks["headline"] > 0.5), 3)
    (loose,) = [item for item in made["items"] if item["kind"] == "other"]
    assert (loose["part"], loose["layer"]) == (None, 1)
    assert near(place(loose), bounds(drawn.masks["print"] > 0.5), 3)


def test_the_tip_of_a_descender_stays_with_its_letter():
    drawn = draw_descender()
    made = make_pieces(drawn.picture, drawn.parts, drawn.layers)
    # The tip lies below the headline's box and in the padding around the subline's.
    assert near(place(piece_of(made, "headline")), bounds(drawn.masks["headline"] > 0.5), 3)
    assert near(place(piece_of(made, "subline")), bounds(drawn.masks["subline"] > 0.5), 3)


def test_a_piece_of_no_part_that_is_nothing_but_specks_shows_nothing():
    speck = np.zeros((9, 9, 4), np.uint8)
    speck[4, 4] = (20, 20, 20, 40)
    assert pieces._shown([10, 10, 9, 9], speck, False) is None
    (x, y), shown = pieces._shown([10, 10, 9, 9], speck, True)
    assert (x, y, shown.shape[:2]) == (14, 14, (1, 1))


def test_a_piece_turned_45_degrees_in_a_tall_picture_keeps_its_angle_within_the_contract():
    drawn = draw_diamond()
    made = make_pieces(drawn.picture, drawn.parts, drawn.layers)
    diamond = piece_of(made, "diamond")
    assert near(place(diamond), drawn.bounds, 6)
    assert 44 <= abs(diamond["turned"]["angle"]) <= 45
    assert diamond["turned"]["width"] == pytest.approx(drawn.side, abs=8)
    assert diamond["turned"]["height"] == pytest.approx(drawn.side, abs=8)
    Pieces.model_validate(made)


@pytest.mark.parametrize("part", ["caption", "route"])
def test_a_thin_stroke_the_split_drew_pale_and_soft_is_read_from_the_picture(part):
    thin = draw_thin()
    item = piece_of(make_pieces(thin.picture, thin.parts, thin.layers), part)
    rgba = np.zeros(thin.masks[part].shape + (4,), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    strokes = thin.thin[part]
    assert np.abs(rgba[..., 3] - thin.masks[part])[strokes].mean() < 0.03
    inked = strokes & (thin.masks[part] > 0.95)
    assert np.abs(rgba[..., :3][inked] - thin.colours[part]).max() < 0.04


def test_the_grain_behind_a_thin_line_does_not_widen_its_piece():
    # A dark line three pixels thick on a light backdrop that is a little darker in a patch above the line.
    target = np.full((60, 120, 3), 0.9, np.float32)
    target[22:27, 40:80] = 0.86
    target[30:33, 10:110] = 0.1
    drawn = np.zeros((60, 120, 4), np.float32)
    drawn[30:33, 10:110] = (0.35, 0.35, 0.35, 1)
    line = (blurred(drawn)[24:39, 4:116] * 255 + 0.5).astype(np.uint8)
    backdrop = np.full((60, 120, 4), 255, np.uint8)
    backdrop[..., :3] = 230
    front = {"kind": "graphic", "layer": 1, "place": [4, 24, 112, 15], "pixels": line, "model": line}
    back = {"kind": "background", "layer": 2, "place": [0, 0, 120, 60], "pixels": backdrop, "model": backdrop}
    edged = read_edges(target, [front, back], 2.0)[0]
    shown = np.nonzero((edged["pixels"][..., 3] >= 8).any(axis=1))[0]
    assert (edged["place"][1] + shown[0], edged["place"][1] + shown[-1] + 1) == (30, 33)


def test_a_soft_piece_drawn_blurred_shows_the_picture_once_solved():
    soft = draw_soft()
    before = stacked_pieces(soft.pieces)
    after = stacked_pieces(solve_soft(soft.target, soft.pieces))
    assert percent_off(before, soft.target) > 10
    assert percent_off(after, soft.target) < 0.5


def test_a_shadow_drawn_too_strong_takes_the_strength_it_has_in_the_picture():
    soft = draw_soft()
    shadow = solve_soft(soft.target, soft.pieces)[1]["pixels"][20:40, 20:100, 3] / 255
    assert soft.pieces[1]["pixels"][30, 60, 3] == 128
    assert np.abs(shadow - 0.25).max() < 0.03


@pytest.mark.parametrize("room", [0, 30])
def test_what_is_behind_a_piece_takes_the_colour_the_picture_shows_through_its_gaps(room):
    grille = draw_grille(room)
    solved = solve_soft(grille.target, grille.pieces)
    backdrop = solved[1]["pixels"] / 255
    bars = np.zeros_like(backdrop)
    bars[room : 160 - room, room : 160 - room] = solved[0]["pixels"] / 255
    # The backdrop was drawn greener behind the bars than the picture has it.
    assert np.abs(grille.pieces[1]["pixels"][60:100, 60:100, :3] / 255 - grille.backdrop).max() > 0.2
    assert np.abs(backdrop[60:100, 60:100, :3] - grille.backdrop).max() < 0.04
    # A gap between two bars is clear, and so is the hole drawn nearly solid.
    assert bars[60:100, 70:74, 3].max() < 0.1
    assert bars[76:82, 76:82, 3].max() < 0.1
    inside = (slice(60, 100), slice(60, 100))
    assert percent_off(stacked_pieces(grille.pieces)[inside], grille.target[inside]) > 50
    assert percent_off(stacked_pieces(solved)[inside], grille.target[inside]) < 2


def test_a_backdrop_drawn_a_little_clear_keeps_its_alpha():
    target = np.full((40, 40, 3), 0.02, np.float32)
    backdrop = np.full((40, 40, 4), 240, np.uint8)
    backdrop[..., :3] = 60
    solved = solve_soft(target, [{"place": [0, 0, 40, 40], "pixels": backdrop}])[0]["pixels"]
    assert (solved[..., 3] == 240).all()


def test_the_backdrop_next_to_a_piece_in_front_keeps_what_the_split_drew():
    target = np.full((60, 120, 3), 0.76, np.float32)
    target[20:40, 30:90] = 0.1
    bar = np.zeros((20, 60, 4), np.uint8)
    bar[...] = (26, 26, 26, 255)
    backdrop = np.full((60, 120, 4), 255, np.uint8)
    backdrop[..., :3] = 204
    pieces = [{"place": [30, 20, 60, 20], "pixels": bar}, {"place": [0, 0, 120, 60], "pixels": backdrop}]
    solved = solve_soft(target, pieces)[1]["pixels"]
    # Beside the bar the backdrop stays as drawn, so the bar leaves no outline; far from it, it is the picture.
    assert solved[30, 27, 0] == 204
    assert solved[30, 5, 0] == 194


def test_the_pieces_fit_the_contract_beside_the_layers(ad, made):
    result = LayerSplitResult.model_validate(
        {
            "layers": [layer.model_dump() for layer in as_contract(ad.layers)],
            "pieces": made,
            "seconds": 1,
            "cpuCores": 1,
            "memoryGib": 1,
            "waitSeconds": 1,
        }
    )
    assert len(result.pieces.items) == len(made["items"])


def test_a_part_planned_in_a_layer_the_split_did_not_give_makes_no_pieces(ad):
    assert make_pieces(ad.picture, ad.parts, ad.layers[: LAYERS - 1]) is None


def test_a_cutout_left_in_the_backdrop_is_stuck_and_has_no_piece():
    drawn = draw_ad(disc_in_backdrop=True)
    made = make_pieces(drawn.picture, drawn.parts, drawn.layers)
    assert made["stuck"] == ["disc"]
    assert "disc" not in [item["part"] for item in made["items"]]


def test_the_app_cuts_the_pieces_of_its_layers(ad, made):
    cut = app.cut_pieces(ad.picture, as_parts(ad.parts), as_contract(ad.layers))
    assert {**cut.model_dump(mode="json"), "seconds": 0} == {**made, "seconds": 0}


def test_the_app_cuts_no_pieces_for_a_call_with_no_parts(ad):
    assert app.cut_pieces(ad.picture, None, as_contract(ad.layers)) is None


def test_a_step_that_throws_leaves_the_app_without_pieces_and_prints_why(ad, monkeypatch, capsys):
    def fail(*_):
        raise ValueError("the cutout failed")

    monkeypatch.setattr(pieces, "cut_layers", fail)
    assert app.cut_pieces(ad.picture, as_parts(ad.parts), as_contract(ad.layers)) is None
    printed = capsys.readouterr().err
    assert "Traceback" in printed
    assert "ValueError: the cutout failed" in printed


def test_pieces_that_do_not_fit_the_contract_leave_the_app_without_pieces(ad, made, monkeypatch, capsys):
    stripe = {**piece_of(made, "stripe"), "turned": {**piece_of(made, "stripe")["turned"], "angle": 46.0}}
    misfit = {**made, "items": [stripe if item["part"] == "stripe" else item for item in made["items"]]}
    monkeypatch.setattr(pieces, "make_pieces", lambda *_: misfit)
    assert app.cut_pieces(ad.picture, as_parts(ad.parts), as_contract(ad.layers)) is None
    assert "angle" in capsys.readouterr().err


def test_a_split_waits_through_a_comfyui_that_goes_quiet_while_it_runs_the_graph(monkeypatch):
    done = {"p1": {"status": {"completed": True}, "outputs": {"saved": {"images": [{"filename": "a.png"}]}}}}
    answers = [{"prompt_id": "p1"}, urllib.error.URLError(TimeoutError("timed out")), TimeoutError("timed out"), done]

    def urlopen(_request, timeout):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(json.dumps(answer).encode())

    monkeypatch.setattr(app.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(app.time, "sleep", lambda _seconds: None)
    assert app.run_graph({}) == [{"filename": "a.png"}]
    assert answers == []


@pytest.mark.parametrize(
    "failure",
    [
        urllib.error.HTTPError("http://x", 500, "broken", None, io.BytesIO(b"why")),
        urllib.error.URLError(ConnectionRefusedError("refused")),
    ],
)
def test_a_split_fails_at_once_when_comfyui_answers_an_error_or_is_gone(monkeypatch, failure):
    answers = [{"prompt_id": "p1"}, failure]

    def urlopen(_request, timeout):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return io.BytesIO(json.dumps(answer).encode())

    monkeypatch.setattr(app.urllib.request, "urlopen", urlopen)
    with pytest.raises(RuntimeError, match="ComfyUI"):
        app.run_graph({})
    assert answers == []


def test_a_split_fails_once_comfyui_has_been_quiet_too_long(monkeypatch):
    clock = iter(range(0, 10_000, 100))

    def urlopen(request, timeout):
        if not isinstance(request, str):
            return io.BytesIO(json.dumps({"prompt_id": "p1"}).encode())
        raise TimeoutError("timed out")

    monkeypatch.setattr(app.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(app.time, "sleep", lambda _seconds: None)
    monkeypatch.setattr(app.time, "monotonic", lambda: next(clock))
    with pytest.raises(RuntimeError, match="stopped answering"):
        app.run_graph({})


def test_a_result_with_layers_and_no_pieces_fits_the_contract(ad):
    layers = as_contract(ad.layers)
    result = LayerSplitResult(layers=layers, pieces=None, seconds=1, cpuCores=1, memoryGib=1, waitSeconds=1)
    assert result.model_dump(mode="json")["pieces"] is None
    assert len(result.layers) == LAYERS


def draw_ad(disc_in_backdrop: bool = False) -> SimpleNamespace:
    """The test ad and its split layers. With `disc_in_backdrop`, the split left the cut-out in the backdrop and
    its own layer empty."""
    rows = np.linspace(0, 1, SIZE, dtype=np.float32)[:, None, None]
    top, bottom = np.array([0.55, 0.78, 0.95], np.float32), np.array([0.95, 0.9, 0.75], np.float32)
    backdrop = np.broadcast_to((1 - rows) * top + rows * bottom, (SIZE, SIZE, 3)).copy()
    grain = np.random.default_rng(7).random((SIZE, SIZE, 3)).astype(np.float32)
    grain = cv2.GaussianBlur(grain, (0, 0), 2) * 0.5 + np.array([0.15, 0.3, 0.2], np.float32)
    colours = {part: grain if colour is None else np.asarray(colour, np.float32) for part, _, _, colour in FRONT}
    masks = {
        "headline": mask(lambda big: bars(big, 40, 50, 9, 14, 44, 10)),
        "label": mask(lambda big: bars(big, 330, 122, 8, 6, 16, 6)),
        "pill": mask(lambda big: rectangle(big, PILL)),
        "stripe": mask(turned_bar),
        "disc": mask(lambda big: cv2.circle(big, (2 * DISC_CENTRE[0], 2 * DISC_CENTRE[1]), 2 * DISC_RADIUS, 255, -1)),
        "backdrop": np.ones((SIZE, SIZE), np.float32),
    }

    picture = backdrop.copy()
    for part, _, _, _ in reversed(FRONT):
        picture = colours[part] * masks[part][..., None] + picture * (1 - masks[part][..., None])
    if disc_in_backdrop:
        backdrop = colours["disc"] * masks["disc"][..., None] + backdrop * (1 - masks["disc"][..., None])

    # What each layer in front of the backdrop holds: the parts planned in it, and in the shapes' layer the stray
    # patch, in the pill's colour.
    drawn_in = {number: [part for part, _, layer, _ in FRONT if layer == number] for number in range(1, LAYERS)}
    if disc_in_backdrop:
        drawn_in[3].remove("disc")
    layers = []
    for number in range(1, LAYERS):
        rgba = np.zeros((SIZE, SIZE, 4), np.float32)
        held = [(masks[part], colours[part] - DRIFT * (part == "disc")) for part in drawn_in[number]]
        if number == 2:
            held.append((mask(lambda big: rectangle(big, STRAY)), colours["pill"]))
        for drawn, colour in held:
            rgba[..., :3] = np.where(drawn[..., None] > 0, colour, rgba[..., :3])
            rgba[..., 3] = np.maximum(rgba[..., 3], drawn)
        layers.append(blurred(rgba))
    if not disc_in_backdrop:
        # The copy of the pill in the cut-out's layer, hidden behind the pill itself.
        layers[2][..., :3] = np.where(masks["pill"][..., None] > 0.5, colours["pill"], layers[2][..., :3])
        layers[2][..., 3] = np.maximum(layers[2][..., 3], masks["pill"])
    layers.append(np.concatenate([cv2.GaussianBlur(backdrop, (0, 0), BLUR), np.ones((SIZE, SIZE, 1), np.float32)], 2))

    parts = [
        {"id": part, "kind": kind, "shadow": "none", "layer": layer, "box": grid_box(masks[part])}
        for part, kind, layer, _ in FRONT
    ]
    parts.append(
        {"id": "backdrop", "kind": "background", "shadow": "none", "layer": LAYERS, "box": grid_box(masks["backdrop"])}
    )
    return SimpleNamespace(picture=as_picture(picture), parts=parts, layers=as_saved(layers), masks=masks)


def draw_diamond() -> SimpleNamespace:
    """A tall picture of one square turned 45 degrees on a plain backdrop, with its two split layers at a working
    size of another shape than the picture: its picture, parts and layers, the square's bounds and its side."""
    width, height, working = 400, 712, (384, 680)
    centre, reach = (200, 300), 90
    corners = [(centre[0], centre[1] - reach), (centre[0] + reach, centre[1])]
    corners += [(centre[0], centre[1] + reach), (centre[0] - reach, centre[1])]
    drawn = np.zeros((height, width), np.uint8)
    cv2.fillPoly(drawn, [np.array(corners, np.int32)], 255)
    diamond = drawn.astype(np.float32) / 255
    backdrop = np.full((height, width, 3), (0.9, 0.88, 0.8), np.float32)
    colour = np.array([0.2, 0.5, 0.3], np.float32)
    picture = colour * diamond[..., None] + backdrop * (1 - diamond[..., None])

    small = cv2.resize(diamond, working, interpolation=cv2.INTER_AREA)
    front = np.concatenate([np.broadcast_to(colour, small.shape + (3,)), small[..., None]], axis=2)
    back = np.concatenate([cv2.resize(backdrop, working), np.ones(small.shape + (1,), np.float32)], axis=2)
    parts = [
        {"id": "diamond", "kind": "graphic", "shadow": "none", "layer": 1, "box": grid_box(diamond)},
        {"id": "backdrop", "kind": "background", "shadow": "none", "layer": 2, "box": grid_box(np.ones_like(diamond))},
    ]
    return SimpleNamespace(
        picture=as_picture(picture),
        parts=parts,
        layers=as_saved([blurred(front), back]),
        bounds=bounds(diamond > 0.5),
        side=reach * 2**0.5,
    )


def draw_sticker(side_by_side: bool = False) -> SimpleNamespace:
    """A picture of a tilted dark sticker with light text on it, each text a planned part with its upright box, and
    its three split layers: its picture, parts and layers, and each part's mask as it was drawn. The text is three
    lines under each other, whose boxes hold letters of the lines next to them; with `side_by_side`, two texts on
    one steeper line, close enough for their boxes to overlap."""
    centre = (256, 256)
    if side_by_side:
        angle, rows = -30.0, {"left": (-51, 0, 5, 12, 30, 8), "right": (47, 0, 6, 9, 30, 6)}
    else:
        angle = STICKER_ANGLE
        rows = {
            line: (0, (index - 1) * 34, count, 9, 22, 6) for index, (line, count) in enumerate(STICKER_LINES.items())
        }
    turn = np.deg2rad(angle)

    def letters(big: np.ndarray, along: float, across: float, count: int, width: int, height: int, gap: int) -> None:
        """A row of bars turned by the sticker's angle, its middle `along` and `across` from the sticker's."""
        first = along - (count * width + (count - 1) * gap) / 2 + width / 2
        for index in range(count):
            at = first + index * (width + gap)
            x = centre[0] + at * np.cos(turn) - across * np.sin(turn)
            y = centre[1] + at * np.sin(turn) + across * np.cos(turn)
            corners = cv2.boxPoints(((2 * x, 2 * y), (2 * width, 2 * height), angle))
            cv2.fillPoly(big, [np.round(corners).astype(np.int32)], 255)

    def sticker(big: np.ndarray) -> None:
        corners = cv2.boxPoints(((2 * centre[0], 2 * centre[1]), (2 * 300, 2 * 140), angle))
        cv2.fillPoly(big, [np.round(corners).astype(np.int32)], 255)

    masks = {text: mask(lambda big, row=row: letters(big, *row)) for text, row in rows.items()}
    masks["sticker"] = mask(sticker)
    light, dark = np.array([1.0, 0.95, 0.3], np.float32), np.array([0.08, 0.08, 0.1], np.float32)
    backdrop = np.full((SIZE, SIZE, 3), (0.95, 0.85, 0.2), np.float32)
    text = np.max([masks[name] for name in rows], axis=0)
    picture = dark * masks["sticker"][..., None] + backdrop * (1 - masks["sticker"][..., None])
    picture = light * text[..., None] + picture * (1 - text[..., None])
    layers = [
        blurred(np.concatenate([np.broadcast_to(colour, (SIZE, SIZE, 3)), drawn[..., None]], axis=2))
        for colour, drawn in ((light, text), (dark, masks["sticker"]))
    ]
    layers.append(np.concatenate([backdrop, np.ones((SIZE, SIZE, 1), np.float32)], axis=2))
    parts = [{"id": name, "kind": "text", "shadow": "none", "layer": 1, "box": grid_box(masks[name])} for name in rows]
    parts.append({"id": "sticker", "kind": "shape", "shadow": "none", "layer": 2, "box": grid_box(masks["sticker"])})
    parts.append(
        {"id": "backdrop", "kind": "background", "shadow": "none", "layer": 3, "box": grid_box(np.ones((SIZE, SIZE)))}
    )
    return SimpleNamespace(picture=as_picture(picture), parts=parts, layers=as_saved(layers), masks=masks)


def draw_small_print() -> SimpleNamespace:
    """A picture of a headline and, far from it, small print that is no planned part (the print on a bottle in the
    photo), both drawn in the text's layer by the split: its picture, parts and layers, and the masks of the
    headline and of the print."""
    masks = {
        "headline": mask(lambda big: bars(big, 40, 60, 9, 14, 44, 10)),
        "print": mask(lambda big: bars(big, 380, 400, 10, 2, 7, 3)),
    }
    colour = np.array([0.1, 0.1, 0.15], np.float32)
    backdrop = np.full((SIZE, SIZE, 3), (0.93, 0.8, 0.6), np.float32)
    text = np.maximum(masks["headline"], masks["print"])
    picture = colour * text[..., None] + backdrop * (1 - text[..., None])
    layers = [
        blurred(np.concatenate([np.broadcast_to(colour, (SIZE, SIZE, 3)), text[..., None]], axis=2)),
        np.concatenate([backdrop, np.ones((SIZE, SIZE, 1), np.float32)], axis=2),
    ]
    parts = [
        {"id": "headline", "kind": "text", "shadow": "none", "layer": 1, "box": grid_box(masks["headline"])},
        {"id": "photo", "kind": "photo", "shadow": "none", "layer": 2, "box": grid_box(np.ones((SIZE, SIZE)))},
    ]
    return SimpleNamespace(picture=as_picture(picture), parts=parts, layers=as_saved(layers), masks=masks)


def draw_descender() -> SimpleNamespace:
    """A picture, 1024 pixels a side, of a headline over a subline. One letter of the headline has a descender: a
    thin stem with a thicker tip, which ends just above the subline. The headline's box leaves the descender out, as
    a plan's box can. Its picture, parts and layers, and the masks of the headline, descender included, and of the
    subline."""
    side = 1024
    letters = np.zeros((side, side), np.float32)
    for left in range(100, 400, 50):
        letters[200:300, left : left + 30] = 1
    headline = letters.copy()
    headline[300:318, 164:167] = 1
    headline[318:328, 158:172] = 1
    subline = np.zeros((side, side), np.float32)
    for left in range(100, 320, 22):
        subline[332:362, left : left + 12] = 1
    masks = {"headline": headline, "subline": subline}
    colour = np.array([0.1, 0.1, 0.15], np.float32)
    backdrop = np.full((side, side, 3), (0.93, 0.9, 0.8), np.float32)
    text = np.maximum(headline, subline)
    picture = colour * text[..., None] + backdrop * (1 - text[..., None])
    layers = [
        blurred(np.concatenate([np.broadcast_to(colour, (side, side, 3)), text[..., None]], axis=2)),
        np.concatenate([backdrop, np.ones((side, side, 1), np.float32)], axis=2),
    ]
    parts = [
        {"id": "headline", "kind": "text", "shadow": "none", "layer": 1, "box": grid_box(letters)},
        {"id": "subline", "kind": "text", "shadow": "none", "layer": 1, "box": grid_box(subline)},
        {"id": "backdrop", "kind": "background", "shadow": "none", "layer": 2, "box": grid_box(np.ones((side, side)))},
    ]
    return SimpleNamespace(picture=as_picture(picture), parts=parts, layers=as_saved(layers), masks=masks)


def draw_thin() -> SimpleNamespace:
    """A picture of small text and of a dot with a thin line from it, on a plain backdrop, split at half its
    size: the thin strokes come back pale and soft. Its picture, parts and layers, each part's mask and colour as
    drawn, and for each part the pixels around its thin strokes."""
    working = SIZE // 2
    colours = {"caption": np.array([0.05, 0.1, 0.3], np.float32), "route": np.array([0.1, 0.5, 0.2], np.float32)}

    def route(big: np.ndarray) -> None:
        cv2.circle(big, (240, 600), 70, 255, -1)
        cv2.line(big, (240, 600), (860, 760), 255, 10)

    masks = {"caption": mask(lambda big: bars(big, 120, 100, 14, 3, 14, 5)), "route": mask(route)}
    line_only = mask(lambda big: cv2.line(big, (340, 626), (860, 760), 255, 10))
    thin = {
        "caption": cv2.dilate(masks["caption"], np.ones((9, 9))) > 0,
        "route": cv2.dilate(line_only, np.ones((9, 9))) > 0,
    }
    backdrop = np.full((SIZE, SIZE, 3), (0.97, 0.96, 0.93), np.float32)
    picture = backdrop.copy()
    layers = []
    for part in ("route", "caption"):
        picture = colours[part] * masks[part][..., None] + picture * (1 - masks[part][..., None])
    for part in ("caption", "route"):
        small = cv2.resize(masks[part], (working, working), interpolation=cv2.INTER_AREA)
        layers.append(
            blurred(np.concatenate([np.broadcast_to(colours[part], small.shape + (3,)), small[..., None]], 2))
        )
        # A thin stroke is drawn mixed with what is behind it.
        layers[-1][..., :3] += (1 - layers[-1][..., 3:4]) * (backdrop[:working, :working] - layers[-1][..., :3]) * 0.6
    layers.append(np.concatenate([backdrop[:working, :working], np.ones((working, working, 1), np.float32)], 2))
    parts = [
        {"id": "caption", "kind": "text", "shadow": "none", "layer": 1, "box": grid_box(masks["caption"])},
        {"id": "route", "kind": "graphic", "shadow": "none", "layer": 2, "box": grid_box(masks["route"])},
        {"id": "backdrop", "kind": "background", "shadow": "none", "layer": 3, "box": grid_box(np.ones((SIZE, SIZE)))},
    ]
    return SimpleNamespace(
        picture=as_picture(picture), parts=parts, layers=as_saved(layers), masks=masks, colours=colours, thin=thin
    )


def draw_soft() -> SimpleNamespace:
    """A picture of a grainy disc on a plain backdrop with a shadow band above it, and its pieces as the split
    model draws them: the disc blurred, the shadow twice as strong as it is. The picture as float RGB and the
    pieces front to back, the backdrop last."""
    size = 160
    grain = cv2.GaussianBlur(np.random.default_rng(5).random((size, size, 3)).astype(np.float32), (0, 0), 1)
    disc = np.zeros((size, size), np.uint8)
    cv2.circle(disc, (2 * 80, 2 * 100), 2 * 40, 255, -1, shift=1)
    disc = cv2.GaussianBlur(disc.astype(np.float32) / 255, (0, 0), 0.7)
    backdrop = np.full((size, size, 3), (0.9, 0.85, 0.6), np.float32)
    target = backdrop.copy()
    target[20:40, 20:100] *= 0.75
    target = grain * disc[..., None] + target * (1 - disc[..., None])
    drawn = blurred(np.concatenate([cv2.GaussianBlur(grain, (0, 0), 2), disc[..., None]], axis=2))
    shadow = np.zeros((size, size, 4), np.float32)
    shadow[20:40, 20:100, 3] = 0.5
    full = np.concatenate([backdrop, np.ones((size, size, 1), np.float32)], axis=2)
    pieces = [
        {"place": [0, 0, size, size], "pixels": (layer * 255 + 0.5).astype(np.uint8)} for layer in (drawn, shadow, full)
    ]
    return SimpleNamespace(target=target, pieces=pieces)


def draw_grille(room: int = 0) -> SimpleNamespace:
    """A picture of dark upright bars on a plain backdrop, with a hole through two of them, and its two pieces as
    the split model draws them: the bars with a haze between them and the hole filled in, and the backdrop, greener
    behind the bars than it is. The picture as float RGB, the backdrop's true colour, and the pieces front to back;
    the bars' piece leaves `room` pixels of the picture free on every side.
    """
    size = 160
    true, greener, dark = (0.9, 0.85, 0.6), (0.65, 0.8, 0.35), (0.1, 0.1, 0.12)
    bars = np.zeros((size, size), np.float32)
    for left in range(40, 120, 12):
        bars[40:120, left : left + 4] = 1
    drawn = np.zeros((size, size, 4), np.float32)
    drawn[..., :3] = dark
    drawn[40:120, 40:120, 3] = 0.3
    drawn[..., 3] = np.maximum(drawn[..., 3], bars)
    drawn[76:82, 76:82, 3] = 0.9
    bars[76:82, 76:82] = 0
    target = np.asarray(dark, np.float32) * bars[..., None] + np.asarray(true, np.float32) * (1 - bars[..., None])
    backdrop = np.ones((size, size, 4), np.float32)
    backdrop[..., :3] = true
    backdrop[36:124, 36:124, :3] = greener
    pieces = [
        {"place": [0, 0, size, size], "pixels": (layer * 255 + 0.5).astype(np.uint8)} for layer in (drawn, backdrop)
    ]
    inner = size - 2 * room
    pieces[0] = {
        "place": [room, room, inner, inner],
        "pixels": pieces[0]["pixels"][room : size - room, room : size - room],
    }
    return SimpleNamespace(target=target, backdrop=np.asarray(true, np.float32), pieces=pieces)


def stacked_pieces(pieces: list[dict]) -> np.ndarray:
    """Pieces drawn over each other, back to front, as float RGB. The last one covers the whole picture."""
    stacked = np.zeros(pieces[-1]["pixels"].shape[:2] + (3,), np.float32)
    for piece in reversed(pieces):
        x, y, width, height = piece["place"]
        rgba = piece["pixels"].astype(np.float32) / 255
        under = stacked[y : y + height, x : x + width]
        stacked[y : y + height, x : x + width] = rgba[..., :3] * rgba[..., 3:4] + under * (1 - rgba[..., 3:4])
    return stacked


def mask(draw) -> np.ndarray:
    """What `draw` draws, as a float mask (0 to 1): drawn at twice the size and shrunk, so its edge is smooth."""
    big = np.zeros((SIZE * 2, SIZE * 2), np.uint8)
    draw(big)
    return cv2.resize(big, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def bars(big: np.ndarray, x: int, y: int, count: int, width: int, height: int, gap: int) -> None:
    """A row of upright bars standing for the letters of a text."""
    for index in range(count):
        left = x + index * (width + gap)
        rectangle(big, (left, y, left + width, y + height))


def rectangle(big: np.ndarray, box: tuple[int, int, int, int]) -> None:
    left, top, right, bottom = box
    cv2.rectangle(big, (2 * left, 2 * top), (2 * right, 2 * bottom), 255, -1)


def turned_bar(big: np.ndarray) -> None:
    corners = cv2.boxPoints(((2 * 380, 2 * 330), (2 * 150, 2 * 26), STRIPE_ANGLE))
    cv2.fillPoly(big, [corners.astype(np.int32)], 255)


def blurred(rgba: np.ndarray) -> np.ndarray:
    """A layer as the split model gives it: a little blurred, its colours kept under the blur."""
    alpha = cv2.GaussianBlur(rgba[..., 3], (0, 0), BLUR)
    multiplied = cv2.GaussianBlur(rgba[..., :3] * rgba[..., 3:4], (0, 0), BLUR)
    rgb = np.where(alpha[..., None] > 1e-4, multiplied / np.maximum(alpha[..., None], 1e-4), 0)
    return np.concatenate([rgb, alpha[..., None]], axis=2).astype(np.float32)


def grid_box(drawn: np.ndarray) -> dict:
    """The box of a drawn mask on the plan's grid."""
    left, top, right, bottom = bounds(drawn > 0.02)
    across, down = GRID / drawn.shape[1], GRID / drawn.shape[0]
    return {
        "left": int(left * across),
        "top": int(top * down),
        "right": min(GRID - 1, int((right - 1) * across) + 1),
        "bottom": min(GRID - 1, int((bottom - 1) * down) + 1),
    }


def as_picture(rgb: np.ndarray) -> Image.Image:
    return Image.fromarray((rgb * 255 + 0.5).astype(np.uint8))


def as_saved(layers: list[np.ndarray]) -> list[np.ndarray]:
    """Layers as a split layer's PNG holds them: rounded to 8 bits."""
    return [(np.clip(layer, 0, 1) * 255 + 0.5).astype(np.uint8).astype(np.float32) / 255 for layer in layers]


def bounds(drawn: np.ndarray) -> tuple[int, int, int, int]:
    """The (left, top, right, bottom) of a mask's set pixels, right and bottom just past them."""
    ys, xs = np.nonzero(drawn)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def place(item: dict) -> tuple[int, int, int, int]:
    """A piece's place as (left, top, right, bottom)."""
    return item["x"], item["y"], item["x"] + item["width"], item["y"] + item["height"]


def near(box: tuple, other: tuple, pixels: int) -> bool:
    """Whether every side of `box` is within `pixels` of the same side of `other`."""
    return all(abs(a - b) <= pixels for a, b in zip(box, other, strict=True))


def piece_of(made: dict, part: str) -> dict:
    (item,) = [item for item in made["items"] if item["part"] == part]
    return item


def pixels_of(item: dict) -> np.ndarray:
    """A piece's PNG as RGBA bytes."""
    return np.asarray(Image.open(io.BytesIO(base64.b64decode(item["png"]))).convert("RGBA"))


def solid_pixels(item: dict, box: tuple[int, int, int, int]) -> int:
    """How many of a piece's pixels inside `box`, given in the picture's pixels, have alpha of 128 or more."""
    left, top, right, bottom = box
    alpha = np.zeros((SIZE, SIZE), np.uint8)
    alpha[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item)[..., 3]
    return int((alpha[top:bottom, left:right] >= 128).sum())


def percent_off(stacked: np.ndarray, target: np.ndarray) -> float:
    """The percent of pixels where `stacked` is off from `target` by more than 8 of 255."""
    return float((np.abs(stacked - target).max(axis=2) * 255 > 8).mean()) * 100


def as_parts(parts: list[dict]) -> list[Part]:
    return [Part.model_validate(part) for part in parts]


def as_contract(layers: list[np.ndarray]) -> list[Layer]:
    """Split layers as the app reads them from ComfyUI: PNGs, base64."""
    out = []
    for layer in layers:
        buffer = io.BytesIO()
        Image.fromarray((layer * 255 + 0.5).astype(np.uint8)).save(buffer, format="PNG")
        out.append(Layer(png=base64.b64encode(buffer.getvalue()).decode(), width=layer.shape[1], height=layer.shape[0]))
    return out


# ---------------------------------------------------------------------------
# Phase B2 regression tests (shadow preservation, z-order overlap, ghosts,
# floating fake veils, and leaked-backdrop-slab de-baking)
# ---------------------------------------------------------------------------
def box_on_grid(left: int, top: int, right: int, bottom: int, w: int, h: int) -> dict:
    return {
        "left": int(left * GRID / w),
        "top": int(top * GRID / h),
        "right": min(GRID - 1, int((right - 1) * GRID / w) + 1),
        "bottom": min(GRID - 1, int((bottom - 1) * GRID / h) + 1),
    }


def test_long_cast_shadow_extending_outside_box_is_preserved():
    """A connected cast shadow reaching far outside Soul's box (e.g. 0039 bottle) must not be clipped."""
    h = w = 256
    bg = np.full((h, w, 4), (0.85, 0.85, 0.85, 1.0), np.float32)
    cut = np.zeros((h, w, 4), np.float32)
    # Bottle body inside [170..220, 60..200]
    cut[60:200, 170:220] = (0.1, 0.45, 0.9, 1.0)
    # Long diagonal/horizontal cast shadow reaching 130px left of the bottle (far outside padded box)
    cut[175:205, 40:175] = (0.0, 0.0, 0.0, 0.35)
    cut[175:205, 40:175, 3] = cv2.GaussianBlur(cut[175:205, 40:175, 3], (0, 0), 3.0)
    pic_rgb = cut[..., :3] * cut[..., 3:4] + bg[..., :3] * (1 - cut[..., 3:4])
    parts = [
        {"id": "bottle", "kind": "cutout", "shadow": "cast", "layer": 1, "box": box_on_grid(170, 60, 220, 200, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([cut, bg]))
    bottle = piece_of(made, "bottle")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[bottle["y"] : bottle["y"] + bottle["height"], bottle["x"] : bottle["x"] + bottle["width"]] = (
        pixels_of(bottle) / 255
    )
    # Far shadow region [182..198, 55..110] (well outside padded box) must retain >75% of its alpha & neutral RGB.
    far_shadow = rgba[182:198, 55:110]
    assert far_shadow[..., 3].mean() > 0.25
    assert far_shadow[..., :3].max() < 0.15


def test_disconnected_floating_fake_veil_is_removed():
    """A disconnected low-alpha haze that does not exist in the picture (e.g. 0039 top-left veil) is stripped."""
    h = w = 256
    bg = np.full((h, w, 4), (0.85, 0.85, 0.85, 1.0), np.float32)
    cut_true = np.zeros((h, w, 4), np.float32)
    cut_true[100:210, 140:210] = (0.1, 0.5, 0.9, 1.0)
    pic_rgb = cut_true[..., :3] * cut_true[..., 3:4] + bg[..., :3] * (1 - cut_true[..., 3:4])
    # Add a fake disconnected grey veil in the top-left corner of Ming's layer (absent from `pic_rgb`).
    cut_noisy = cut_true.copy()
    cut_noisy[10:70, 10:70] = (0.3, 0.3, 0.3, 0.22)
    parts = [
        {"id": "bottle", "kind": "cutout", "shadow": "cast", "layer": 1, "box": box_on_grid(140, 100, 210, 210, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([cut_noisy, bg]))
    bottle = piece_of(made, "bottle")
    assert bottle["x"] > 100 and bottle["y"] > 70


def test_z_order_swapped_overlapping_prop_does_not_bleed_into_front_cutout():
    """When a behind-listed cutout physically overlaps on top of a front-listed cutout in the original ad
    (e.g. 0008 orange pizza tip overlapping on top of L3 black phone bezel), the orange pixels must NOT bleed
    onto the phone piece."""
    h = w = 256
    bg = np.full((h, w, 4), (0.98, 0.85, 0.1, 1.0), np.float32)
    # L1 (listed front): clean dark phone on right half
    phone = np.zeros((h, w, 4), np.float32)
    phone[40:220, 120:220] = (0.08, 0.08, 0.10, 1.0)
    # L2 (listed behind): bright orange pizza on left whose tip overlaps [90..150, 100..150] over the phone!
    pizza = np.zeros((h, w, 4), np.float32)
    pizza[90:150, 30:150] = (0.95, 0.42, 0.08, 1.0)
    # In the actual picture, pizza is drawn ON TOP of phone!
    pic_rgb = bg[..., :3].copy()
    pic_rgb = phone[..., :3] * phone[..., 3:4] + pic_rgb * (1 - phone[..., 3:4])
    pic_rgb = pizza[..., :3] * pizza[..., 3:4] + pic_rgb * (1 - pizza[..., 3:4])
    parts = [
        {"id": "phone", "kind": "cutout", "shadow": "none", "layer": 1, "box": box_on_grid(120, 40, 220, 220, w, h)},
        {"id": "pizza", "kind": "cutout", "shadow": "none", "layer": 2, "box": box_on_grid(30, 90, 150, 150, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([phone, pizza, bg]))
    phone_item = piece_of(made, "phone")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[
        phone_item["y"] : phone_item["y"] + phone_item["height"],
        phone_item["x"] : phone_item["x"] + phone_item["width"],
    ] = pixels_of(phone_item) / 255
    # Inside the pizza-overlap region on the phone, red channel must stay dark (no orange pizza bleed!).
    overlap_patch = rgba[100:140, 125:145, :3]
    assert overlap_patch[..., 0].mean() < 0.20


def test_cutout_shadow_does_not_bake_backdrop_colour():
    """Soft shadow pixels on a cutout must keep clean neutral shadow RGB instead of baking colored backdrop."""
    h = w = 256
    bg = np.full((h, w, 4), (0.08, 0.25, 0.95, 1.0), np.float32)  # vivid blue backdrop
    shoe = np.zeros((h, w, 4), np.float32)
    shoe[60:140, 70:190] = (0.95, 0.95, 0.95, 1.0)
    # Soft neutral shadow under the shoe with slight mismatch to target (simulating Ming shadow tolerance)
    shoe[142:180, 75:185] = (0.05, 0.05, 0.05, 0.35)
    # Picture has a slightly different shadow darkness on bright blue backdrop
    pic_rgb = bg[..., :3].copy()
    pic_rgb[60:140, 70:190] = (0.95, 0.95, 0.95)
    pic_rgb[142:180, 75:185] *= 0.80  # brighter blue than 1-0.35=0.65 -> old soft.py baked blue into shadow!
    parts = [
        {"id": "shoe", "kind": "cutout", "shadow": "drop", "layer": 1, "box": box_on_grid(70, 60, 190, 140, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([shoe, bg]))
    shoe_item = piece_of(made, "shoe")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[
        shoe_item["y"] : shoe_item["y"] + shoe_item["height"],
        shoe_item["x"] : shoe_item["x"] + shoe_item["width"],
    ] = pixels_of(shoe_item) / 255
    shad = rgba[152:170, 90:170]
    assert shad[..., 3].mean() > 0.20
    # Blue channel must NOT be baked into the shadow!
    assert (shad[..., 2] - shad[..., 0]).mean() < 0.10


def test_occluded_ghost_layer_is_dropped():
    """A redundant layer almost entirely hidden behind a front layer whose removal does not worsen the picture
    (e.g. 0289 iPhone L4 ghost) is dropped cleanly."""
    h = w = 256
    bg = np.full((h, w, 4), (0.9, 0.9, 0.9, 1.0), np.float32)
    front = np.zeros((h, w, 4), np.float32)
    front[40:200, 40:200] = (0.2, 0.4, 0.8, 1.0)
    ghost = np.zeros((h, w, 4), np.float32)
    ghost[42:198, 42:198] = (0.2, 0.4, 0.8, 1.0)  # 100% occluded by front!
    pic_rgb = front[..., :3] * front[..., 3:4] + bg[..., :3] * (1 - front[..., 3:4])
    parts = [
        {"id": "front", "kind": "cutout", "shadow": "none", "layer": 1, "box": box_on_grid(40, 40, 200, 200, w, h)},
        {"id": "ghost", "kind": "cutout", "shadow": "none", "layer": 2, "box": box_on_grid(42, 42, 198, 198, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([front, ghost, bg]))
    assert "ghost" not in [item["part"] for item in made["items"]]
    assert "front" in [item["part"] for item in made["items"]]


def test_leaked_opaque_floor_slab_is_debaked_into_transparent_shadow():
    """When Ming leaks an opaque grey floor + baked shadow onto a chair cutout (like the IKEA chair ad) and a
    semantic `segment_object` mask isolates the chair, lit floor becomes alpha=0 and shadowed floor becomes pure
    transparent black shadow."""
    h = w = 256
    floor = np.full((h, w, 4), (0.82, 0.82, 0.80, 1.0), np.float32)
    chair = np.zeros((h, w, 4), np.float32)
    # Leaked opaque grey floor slab around chair legs
    chair[140:240, 30:220] = (0.82, 0.82, 0.80, 1.0)
    # Shadowed portion of leaked opaque floor (darkened to 0.65 * floor, still opaque alpha=1!)
    chair[165:210, 40:140, :3] = (0.82 * 0.65, 0.82 * 0.65, 0.80 * 0.65)
    # Actual chair body (wooden/blue) inside [60..190, 110..190]
    chair[60:190, 110:190] = (0.15, 0.38, 0.72, 1.0)
    pic_rgb = chair[..., :3] * chair[..., 3:4] + floor[..., :3] * (1 - chair[..., 3:4])

    def fake_sam(_rgb_u8, _box, _name):
        m = np.zeros((h, w), np.float32)
        m[60:190, 110:190] = 1.0
        return m

    parts = [
        {"id": "chair", "kind": "cutout", "shadow": "cast", "layer": 1, "box": box_on_grid(110, 60, 190, 190, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([chair, floor]), segment_object=fake_sam)
    item = piece_of(made, "chair")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    # 1. Chair body stays 100% solid blue!
    assert rgba[90:150, 130:170, 3].mean() > 0.99
    assert rgba[90:150, 130:170, 2].mean() > 0.65
    # 2. Lit leaked floor [220..235, 160..210] is completely gone (alpha ~ 0)!
    assert rgba[220:235, 160:210, 3].mean() < 0.05
    # 2b. Zero outward binary-dilation halo: lit floor 1-2px outside chair leg [145..160, 108..110] stays transparent!
    assert rgba[145:160, 108:110, 3].mean() < 0.10
    # 3. Shadowed leaked floor [175..200, 55..95] became pure transparent black shadow (alpha ~ 0.33, RGB ~ 0)!
    debaked = rgba[175:200, 55:95]
    assert 0.20 < debaked[..., 3].mean() < 0.48
    assert debaked[..., :3].max() < 0.10


def test_stray_fragment_of_same_part_on_wrong_layer_is_dropped():
    """When Ming leaks a tiny fragment of a logo/cutout onto a front layer while the full piece sits on its
    planned layer (e.g. 0040 STILLNEST 14x22 sliver on L1 + 246x24 logo on L2), only the primary piece is emitted."""
    h = w = 256
    bg = np.full((h, w, 4), (0.95, 0.94, 0.90, 1.0), np.float32)
    l1 = np.zeros((h, w, 4), np.float32)
    l1[20:32, 20:30] = (0.1, 0.15, 0.2, 1.0)  # tiny stray fragment of logo on L1
    l2 = np.zeros((h, w, 4), np.float32)
    l2[20:36, 20:140] = (0.1, 0.15, 0.2, 1.0)  # full logo on L2
    pic_rgb = bg[..., :3].copy()
    pic_rgb[20:36, 20:140] = (0.1, 0.15, 0.2)
    parts = [
        {"id": "logo", "kind": "logo", "shadow": "none", "layer": 2, "box": box_on_grid(20, 20, 140, 36, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, l2, bg]))
    logos = [item for item in made["items"] if item["part"] == "logo"]
    assert len(logos) == 1
    assert logos[0]["layer"] == 2
    assert logos[0]["width"] >= 110


def test_missing_front_text_is_not_pasted_onto_clean_shape():
    """When Ming omits small front text from L1 while L2 is a clean flat cream panel (like 0050 panel, 0075 yellow
    zigzag, 0088 blue_panel), `ad_pixels`, `edges`, and `soft` must NOT copy the dark front text from the original
    picture onto the clean panel."""
    h = w = 256
    bg = np.full((h, w, 4), (0.2, 0.25, 0.3, 1.0), np.float32)
    panel = np.zeros((h, w, 4), np.float32)
    panel[20:236, 30:226] = (0.97, 0.94, 0.86, 1.0)
    l1_empty = np.zeros((h, w, 4), np.float32)  # Ming missed drawing front text on L1!
    pic_rgb = panel[..., :3] * panel[..., 3:4] + bg[..., :3] * (1 - panel[..., 3:4])
    # Dark navy text sits in the original picture over the clean cream panel
    pic_rgb[120:145, 70:185] = (0.08, 0.12, 0.22)
    parts = [
        {"id": "caption", "kind": "text", "shadow": "none", "layer": 1, "box": box_on_grid(70, 120, 185, 145, w, h)},
        {"id": "panel", "kind": "shape", "shadow": "none", "layer": 2, "box": box_on_grid(30, 20, 226, 236, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1_empty, panel, bg]))
    item = piece_of(made, "panel")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    # Panel stays pure cream where Ming missed the front text — dark navy text is NOT baked in!
    patch = rgba[124:141, 74:181, :3]
    assert patch.mean() > 0.85


def test_shape_drop_shadow_does_not_bake_behind_texture():
    """When a flat shape with a soft drop shadow (like 0038 price_badge) sits over a slightly misaligned behind
    layer, `soft.py` must NOT bake bright behind-layer colours/textures into the shape's drop shadow."""
    h = w = 256
    bg = np.full((h, w, 4), (0.85, 0.85, 0.88, 1.0), np.float32)
    # Behind cutout has a bright blue stripe (shifted slightly vs picture to simulate Ming misalignment!)
    behind = np.zeros((h, w, 4), np.float32)
    behind[110:210, 40:210] = (0.10, 0.22, 0.90, 1.0)
    badge = np.zeros((h, w, 4), np.float32)
    badge[60:130, 60:196] = (0.70, 0.95, 0.10, 1.0)
    # Soft neutral dark drop shadow extending 18px below the neon-green pill
    for dy in range(1, 20):
        badge[130 + dy, 65:191] = (0.04, 0.04, 0.05, max(0.0, 0.45 * (1.0 - dy / 20.0)))
    # Picture has the blue stripe shifted by 4px so `target - behind` is bright blue under the shadow
    pic_bg = bg[..., :3].copy()
    pic_bg[114:214, 44:214] = (0.10, 0.22, 0.90)
    pic_rgb = badge[..., :3] * badge[..., 3:4] + pic_bg * (1 - badge[..., 3:4])
    parts = [
        {"id": "badge", "kind": "shape", "shadow": "drop", "layer": 1, "box": box_on_grid(60, 60, 196, 130, w, h)},
        {"id": "shoe", "kind": "cutout", "shadow": "none", "layer": 2, "box": box_on_grid(40, 110, 210, 210, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([badge, behind, bg]))
    item = piece_of(made, "badge")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    shad = rgba[135:146, 75:180]
    assert shad[..., 3].mean() > 0.12
    # Blue channel must NOT be baked into the neutral dark drop shadow!
    assert (shad[..., 2] - shad[..., 0]).max() < 0.12


def test_layer_shifted_text_is_kept_whole_and_not_shredded_into_shapes():
    """When Ming draws a text part (e.g. 0071 `product-copy`) on L2 instead of its planned L1, `cutout.py`
    reconciles the part onto L2 so its letters stay intact as one text piece rather than being shredded across
    neighboring L2 shapes (`divider`, `offer-pill`)."""
    h = w = 256
    bg = np.full((h, w, 4), (0.85, 0.55, 0.35, 1.0), np.float32)
    l1 = np.zeros((h, w, 4), np.float32)  # Ming forgot to draw product-copy on L1!
    l2 = np.zeros((h, w, 4), np.float32)
    # L2 divider above text
    l2[50:54, 30:90] = (0.95, 0.90, 0.78, 1.0)
    # L2 text letters drawn on L2 instead of L1 (several disconnected bars in [70..95, 30..180])
    for x in range(32, 172, 14):
        l2[72:92, x : x + 8] = (0.20, 0.12, 0.08, 1.0)
    # L2 offer-pill below text
    l2[112:142, 30:175] = (0.95, 0.90, 0.78, 1.0)
    pic_rgb = l2[..., :3] * l2[..., 3:4] + bg[..., :3] * (1 - l2[..., 3:4])
    parts = [
        {"id": "product-copy", "kind": "text", "shadow": "none", "layer": 1, "box": box_on_grid(28, 68, 182, 98, w, h)},
        {"id": "divider", "kind": "graphic", "shadow": "none", "layer": 2, "box": box_on_grid(28, 48, 92, 56, w, h)},
        {
            "id": "offer-pill",
            "kind": "shape",
            "shadow": "none",
            "layer": 2,
            "box": box_on_grid(28, 110, 177, 144, w, h),
        },
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, l2, bg]))
    pc = piece_of(made, "product-copy")
    div = piece_of(made, "divider")
    pill = piece_of(made, "offer-pill")
    # All letters stay whole in product-copy (32..166 = 134px); divider & offer-pill have zero stolen letters!
    assert pc["width"] >= 132
    assert div["height"] <= 12
    assert pill["height"] <= 40


def test_native_res_cutout_keeps_smooth_anti_aliased_edge_over_noisy_bg():
    """At native resolution (scale_factor == 1.0), a tilted cutout's smooth anti-aliased Ming alpha must NOT
    pick up grainy sawtooth noise from a textured/noisy background."""
    h = w = 256
    rng = np.random.default_rng(42)
    bg_rgb = np.clip(0.5 + rng.normal(0, 0.14, (h, w, 3)), 0, 1).astype(np.float32)
    bg = np.concatenate([bg_rgb, np.ones((h, w, 1), np.float32)], axis=2)
    # Smooth tilted green bottle edge drawn at 4x supersampling
    big = np.zeros((h * 4, w * 4), np.float32)
    pts = np.array([[280, 160], [720, 220], [660, 860], [220, 800]], np.int32)
    cv2.fillPoly(big, [pts], 1.0)
    a_smooth = cv2.resize(big, (w, h), interpolation=cv2.INTER_AREA)
    bottle_rgb = np.broadcast_to(np.array([0.45, 0.72, 0.25], np.float32), (h, w, 3))
    bottle = np.concatenate([bottle_rgb, a_smooth[..., None]], axis=2)
    pic_rgb = bottle[..., :3] * a_smooth[..., None] + bg_rgb * (1 - a_smooth[..., None])
    parts = [
        {"id": "bottle", "kind": "cutout", "shadow": "none", "layer": 1, "box": box_on_grid(50, 35, 185, 220, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([bottle, bg]))
    item = piece_of(made, "bottle")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    edge = (a_smooth > 0.05) & (a_smooth < 0.95)
    # Alpha along the smooth tilted rim stays faithful to Ming's silky anti-aliased alpha (no grain transfer!)
    assert np.abs(rgba[..., 3][edge] - a_smooth[edge]).mean() < 0.03


def test_smooth_backdrop_does_not_absorb_text_glow_halo():
    """When front text has a subtle outer glow/shadow over a clean flat green backdrop (like 0149), the
    backdrop stays smooth uniform green without absorbing the glowing text halo."""
    h = w = 256
    green = np.array([0.08, 0.56, 0.22], np.float32)
    bg = np.concatenate([np.broadcast_to(green, (h, w, 3)), np.ones((h, w, 1), np.float32)], axis=2)
    text_a = np.zeros((h, w), np.float32)
    text_a[80:115, 50:205] = 1.0
    l1_rgb = np.broadcast_to(np.array([0.98, 0.98, 0.98], np.float32), (h, w, 3))
    l1 = np.concatenate([l1_rgb, text_a[..., None]], axis=2)
    # Picture has a bright green glow (+0.14) around the text over the flat green wall
    glow = cv2.GaussianBlur(text_a, (0, 0), 6.0) * (1.0 - text_a)
    pic_bg = np.clip(bg[..., :3] + glow[..., None] * np.array([0.12, 0.22, 0.12], np.float32), 0, 1)
    pic_rgb = l1[..., :3] * text_a[..., None] + pic_bg * (1 - text_a[..., None])
    parts = [
        {"id": "headline", "kind": "text", "shadow": "none", "layer": 1, "box": box_on_grid(48, 78, 207, 117, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, bg]))
    item = piece_of(made, "bg")
    out_bg = pixels_of(item)[..., :3] / 255
    rim = glow > 0.15
    assert np.abs(out_bg[rim] - green).max() < 0.06


def test_bright_cutout_does_not_bleed_white_cloud_into_dark_drop_shadow():
    """When a bright white bottle cutout casts a soft dark drop shadow right beside its shoulder (like 0086),
    `_restore_cutout` must NOT extrapolate bright white foreground RGB outward onto the dark shadow pixels."""
    h = w = 256
    bg = np.full((h, w, 4), (0.85, 0.88, 0.80, 1.0), np.float32)
    bottle = np.zeros((h, w, 4), np.float32)
    # Soft dark drop shadow extending 12px left of the white bottle shoulder
    for dx in range(1, 14):
        bottle[60:200, 100 - dx] = (0.04, 0.04, 0.05, max(0.0, 0.45 * (1.0 - dx / 14.0)))
    # Bright white bottle body
    bottle[60:200, 100:190] = (0.96, 0.96, 0.96, 1.0)
    pic_rgb = bottle[..., :3] * bottle[..., 3:4] + bg[..., :3] * (1 - bottle[..., 3:4])
    parts = [
        {"id": "bottle", "kind": "cutout", "shadow": "drop", "layer": 1, "box": box_on_grid(98, 58, 192, 202, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([bottle, bg]))
    item = piece_of(made, "bottle")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    # Dark shadow 2-4px outside the white bottle must stay dark (NO white cloud extrapolated onto it!)
    shad_rim = rgba[80:180, 96:99]
    assert shad_rim[..., 3].mean() > 0.25
    assert shad_rim[..., :3].mean() < 0.15


def test_slab_cleaner_skips_layer_when_planned_cutout_is_empty():
    """When a cutout planned on L1 was actually drawn elsewhere while a shape (`edge-band`, like 0115 L4) sits on
    L1, `_debake_leaked_backdrop_slab` must NOT invoke `segment_object` or erase the shape."""
    h = w = 256
    bg = np.full((h, w, 4), (0.60, 0.25, 0.28, 1.0), np.float32)
    l1 = np.zeros((h, w, 4), np.float32)
    # Left vertical edge-band shape (slightly close to bg colour) on L1; planned cutout box on right is EMPTY!
    l1[:, 0:30] = (0.58, 0.24, 0.27, 1.0)
    pic_rgb = l1[..., :3] * l1[..., 3:4] + bg[..., :3] * (1 - l1[..., 3:4])

    called = [0]

    def fake_seg(_rgb, _box, _name):
        called[0] += 1
        return np.zeros((h, w), np.float32)

    parts = [
        {
            "id": "missing-hoop",
            "kind": "cutout",
            "shadow": "none",
            "layer": 1,
            "box": box_on_grid(120, 80, 220, 180, w, h),
        },
        {"id": "edge-band", "kind": "shape", "shadow": "none", "layer": 1, "box": box_on_grid(0, 0, 30, h, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 2, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, bg]), segment_object=fake_seg)
    assert called[0] == 0
    eb = piece_of(made, "edge-band")
    assert eb["width"] >= 28 and eb["height"] >= 250


def test_layer_shifted_text_over_shifted_panel_recovers_captions_and_faint_divider():
    """When Ming draws L1 captions on L2 while ALSO shifting an L4/L5 cream panel onto L3 (like 0050), Step 1b
    must match the captions to their small letter CCs on L2 (NOT to the giant solid panel slab on L3!) and keep a
    faint semi-transparent L2 divider on L2."""
    h = w = 256
    bg = np.full((h, w, 4), (0.15, 0.25, 0.45, 1.0), np.float32)
    l1 = np.zeros((h, w, 4), np.float32)  # planned for caption, empty!
    l2 = np.zeros((h, w, 4), np.float32)  # Ming actually drew caption + faint vertical divider here
    # Draw 3 solid letter blocks inside caption box [80..176, 130..150]
    l2[134:146, 86:96] = (0.04, 0.08, 0.25, 1.0)
    l2[134:146, 102:112] = (0.04, 0.08, 0.25, 1.0)
    l2[134:146, 118:128] = (0.04, 0.08, 0.25, 1.0)
    # Thin semi-transparent vertical divider on L2 (alpha=0.40 < SOLID=0.50!)
    l2[100:180, 190:192] = (0.20, 0.22, 0.28, 0.40)
    # Ming drew the cream panel on L3 (planned on L4!) covering the whole right half including caption & divider
    l3 = np.zeros((h, w, 4), np.float32)
    l3[30:226, 60:230] = (0.98, 0.96, 0.90, 1.0)
    l4 = np.zeros((h, w, 4), np.float32)  # planned for panel, empty!
    # Composite picture
    pic_rgb = bg[..., :3].copy()
    for lyr in (l3, l2):
        pic_rgb = lyr[..., :3] * lyr[..., 3:4] + pic_rgb * (1 - lyr[..., 3:4])
    parts = [
        {"id": "caption", "kind": "text", "shadow": "none", "layer": 1, "box": box_on_grid(80, 130, 176, 150, w, h)},
        {
            "id": "divider",
            "kind": "graphic",
            "shadow": "none",
            "layer": 2,
            "box": box_on_grid(188, 100, 194, 180, w, h),
        },
        {"id": "panel", "kind": "shape", "shadow": "none", "layer": 4, "box": box_on_grid(60, 30, 230, 226, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 5, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, l2, l3, l4, bg]))
    cap = piece_of(made, "caption")
    assert cap["layer"] == 2
    assert cap["width"] >= 38 and cap["height"] >= 10
    div = piece_of(made, "divider")
    assert div["layer"] == 2
    assert div["height"] >= 70
    pan = piece_of(made, "panel")
    assert pan["layer"] == 3
    assert pan["width"] >= 165 and pan["height"] >= 190


def test_same_layer_frame_is_not_stolen_by_overlapping_cross_layer_photo():
    """When a circular frame ring on L1 (e.g. 0242 `photo_frame` or 0234 `photo-frame`) has nearly the same
    bounding box as a circular photo cutout on L2 (`photo_card`), L2 must NOT steal L1's frame ring."""
    h = w = 256
    bg = np.full((h, w, 4), (0.30, 0.08, 0.14, 1.0), np.float32)
    yy, xx = np.ogrid[:h, :w]
    dist = np.sqrt((xx - 128) ** 2 + (yy - 128) ** 2)
    # L1: thin cream circular ring (radius 86..90)
    l1 = np.zeros((h, w, 4), np.float32)
    ring = (dist >= 86) & (dist <= 90)
    l1[ring] = (0.98, 0.96, 0.90, 1.0)
    # L2: filled circular photo disc (radius <= 88)
    l2 = np.zeros((h, w, 4), np.float32)
    disc = dist <= 88
    l2[disc] = (0.45, 0.25, 0.30, 1.0)
    pic_rgb = bg[..., :3].copy()
    for lyr in (l2, l1):
        pic_rgb = lyr[..., :3] * lyr[..., 3:4] + pic_rgb * (1 - lyr[..., 3:4])
    parts = [
        # Slightly looser planned box for frame, tighter for photo_card (higher IoU with ring bounds!)
        {
            "id": "photo_frame",
            "kind": "graphic",
            "shadow": "none",
            "layer": 1,
            "box": box_on_grid(35, 35, 221, 221, w, h),
        },
        {
            "id": "photo_card",
            "kind": "cutout",
            "shadow": "none",
            "layer": 2,
            "box": box_on_grid(38, 38, 218, 218, w, h),
        },
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l1, l2, bg]))
    frame = piece_of(made, "photo_frame")
    card = piece_of(made, "photo_card")
    assert frame["layer"] == 1
    assert frame["width"] >= 175 and frame["height"] >= 175
    assert card["layer"] == 2
    assert card["width"] >= 170 and card["height"] >= 170


def test_debake_leaked_slab_does_not_turn_slight_floor_tint_into_grey_veil():
    """When Ming leaks an opaque cream floor slab below a cutout (like 0040 Stillnest) whose lit floor is ~6%
    darker than the backdrop behind it, de-baking must make the lit floor strictly transparent (NO grey veil!),
    drop disconnected outer dark rings (like 0106 Nykaa), and keep genuine connected dark cast shadows unclipped."""
    h = w = 256
    bg_col = np.array([0.96, 0.95, 0.92], np.float32)
    bg = np.concatenate([np.broadcast_to(bg_col, (h, w, 3)), np.ones((h, w, 1), np.float32)], axis=2)
    l1 = np.zeros((h, w, 4), np.float32)
    # Leaked opaque cream floor across entire bottom half (5% darker than backdrop -> k_est ~ 0.95)
    l1[130:, :] = (bg_col[0] * 0.95, bg_col[1] * 0.95, bg_col[2] * 0.95, 1.0)
    # Genuine connected dark cast shadow right under the object extending outside box bottom
    l1[130:175, 95:165] = (bg_col[0] * 0.55, bg_col[1] * 0.55, bg_col[2] * 0.55, 1.0)
    # Disconnected dark outer mark far away from the object (like 0106 outer ring)
    l1[225:235, 20:80] = (bg_col[0] * 0.50, bg_col[1] * 0.50, bg_col[2] * 0.50, 1.0)
    # Solid foreground object (terracotta cushion + figure)
    l1[40:132, 75:180] = (0.82, 0.42, 0.34, 1.0)
    l0 = np.zeros((h, w, 4), np.float32)  # L1 text layer above the cutout
    l0[185:205, 40:200] = (0.10, 0.15, 0.22, 1.0)
    pic_rgb = l1[..., :3] * l1[..., 3:4] + bg[..., :3] * (1 - l1[..., 3:4])
    pic_rgb = l0[..., :3] * l0[..., 3:4] + pic_rgb * (1 - l0[..., 3:4])

    def fake_seg(_rgb, _box, _name):
        m = np.zeros((h, w), np.float32)
        m[40:132, 75:180] = 1.0
        return m

    parts = [
        {
            "id": "headline",
            "kind": "text",
            "shadow": "none",
            "layer": 1,
            "box": box_on_grid(38, 182, 202, 208, w, h),
        },
        {"id": "woman", "kind": "cutout", "shadow": "cast", "layer": 2, "box": box_on_grid(75, 40, 180, 132, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 3, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    made = make_pieces(as_picture(pic_rgb), parts, as_saved([l0, l1, bg]), segment_object=fake_seg)
    item = piece_of(made, "woman")
    rgba = np.zeros((h, w, 4), np.float32)
    rgba[item["y"] : item["y"] + item["height"], item["x"] : item["x"] + item["width"]] = pixels_of(item) / 255
    # Lit 5%-tinted floor region (INCLUDING directly behind L1 headline text!) is strictly transparent (NO box stamp!)
    assert rgba[182:220, 10:240, 3].max() < 0.02
    # Disconnected dark outer mark is gone!
    assert rgba[225:235, 20:80, 3].max() < 0.02
    # Genuine connected cast shadow under the object stays intact and unclipped!
    assert rgba[140:168, 105:155, 3].mean() > 0.20


def floor_under_a_bottle() -> SimpleNamespace:
    """A bottle standing on a blue floor, with a towel on the floor, split the way the split model drew it once: the
    bottle alone in front, the towel and the whole floor in one layer behind it, and a plain white backdrop, though
    the plan gave the floor to the backdrop. The bottle's print is drawn with the texts, in front of the bottle."""
    h = w = 256
    bg = np.ones((h, w, 4), np.float32)
    texts = np.zeros((h, w, 4), np.float32)
    texts[20:40, 10:100] = (0.08, 0.15, 0.45, 1.0)
    texts[120:126, 160:200] = (0.08, 0.15, 0.45, 1.0)
    bottle = np.zeros((h, w, 4), np.float32)
    bottle[40:215, 130:225] = (0.96, 0.96, 0.98, 1.0)
    bottle[40:65, 150:205] = (0.95, 0.70, 0.78, 1.0)
    floor = np.zeros((h, w, 4), np.float32)
    floor[180:, :] = (0.74, 0.85, 0.96, 1.0)
    floor[185:250, 10:120] = (0.50, 0.68, 0.90, 1.0)
    rgb = bg[..., :3]
    for layer in (floor, bottle, texts):
        rgb = layer[..., :3] * layer[..., 3:4] + rgb * (1 - layer[..., 3:4])
    parts = [
        {"id": "headline", "kind": "text", "shadow": "none", "layer": 1, "box": box_on_grid(8, 18, 102, 42, w, h)},
        {"id": "bottle", "kind": "cutout", "shadow": "none", "layer": 2, "box": box_on_grid(116, 32, 240, 226, w, h)},
        {"id": "towel", "kind": "cutout", "shadow": "none", "layer": 3, "box": box_on_grid(0, 172, 139, 256, w, h)},
        {"id": "bg", "kind": "background", "shadow": "none", "layer": 4, "box": box_on_grid(0, 0, w, h, w, h)},
    ]
    picture = as_picture(rgb)
    return SimpleNamespace(made=make_pieces(picture, parts, as_saved([texts, bottle, floor, bg])), size=(w, h))


def test_a_floor_drawn_behind_a_bottle_is_not_cut_by_the_bottles_box():
    made = floor_under_a_bottle().made
    bottle = piece_of(made, "bottle")
    assert bottle["layer"] == 2
    towel = piece_of(made, "towel")
    # The towel's layer stays one piece: the towel and the whole floor, past the towel's box and under the bottle's.
    assert towel["x"] == 0 and towel["x"] + towel["width"] == 256
    alpha = pixels_of(towel)[..., 3]
    assert alpha[200 - towel["y"], 230 - towel["x"]] > 250


def test_the_print_drawn_with_the_texts_on_a_bottle_is_still_the_bottles():
    made = floor_under_a_bottle().made
    assert [item["part"] for item in made["items"] if item["layer"] == 1] == ["headline"]
    bottle = piece_of(made, "bottle")
    shown = pixels_of(bottle)[122 - bottle["y"], 180 - bottle["x"]]
    assert shown[3] == 255 and shown[2] > 90 and shown[0] < 60
