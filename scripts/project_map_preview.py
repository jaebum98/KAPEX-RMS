#!/usr/bin/env python3
"""Project the floor and a horizontal cross section of an uncompressed GLB."""
import argparse
import hashlib
import itertools
import json
import mmap
from pathlib import Path
import struct

import numpy as np
from PIL import Image, ImageDraw


def node_transform(node):
    if "matrix" in node:
        return np.array(node["matrix"]).reshape(4, 4).T
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    rotation = np.array([
        [1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
        [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
        [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)],
    ])
    transform = np.eye(4)
    transform[:3, :3] = rotation * node.get("scale", (1, 1, 1))
    transform[:3, 3] = node.get("translation", (0, 0, 0))
    return transform


def geometry(document, data, binary_offset):
    def accessor(index, columns):
        entry = document["accessors"][index]
        view = document["bufferViews"][entry["bufferView"]]
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[
            entry["componentType"]])
        return np.ndarray((entry["count"], columns), dtype, data,
                          binary_offset + view.get("byteOffset", 0) + entry.get("byteOffset", 0),
                          (view.get("byteStride", dtype.itemsize * columns), dtype.itemsize))

    def visit(index, parent):
        node = document["nodes"][index]
        matrix = parent @ node_transform(node)
        if "mesh" in node:
            for primitive in document["meshes"][node["mesh"]]["primitives"]:
                if primitive.get("mode", 4) != 4:
                    raise ValueError("Expected triangular GLB meshes")
                positions = accessor(primitive["attributes"]["POSITION"], 3)
                vertices = positions @ matrix[:3, :3].T + matrix[:3, 3]
                corners = np.array(list(itertools.product(*zip(positions.min(0), positions.max(0)))))
                bounds = corners @ matrix[:3, :3].T + matrix[:3, 3]
                indices = (accessor(primitive["indices"], 1).ravel() if "indices" in primitive
                           else np.arange(len(vertices)))
                yield vertices[indices.reshape(-1, 3)], bounds
        for child in node.get("children", []):
            yield from visit(child, matrix)

    for root in document["scenes"][document.get("scene", 0)]["nodes"]:
        yield from visit(root, np.eye(4))


def project(source, output, slice_y, pixels):
    with source.open("rb") as file, mmap.mmap(file.fileno(), 0, access=mmap.ACCESS_READ) as data:
        magic, version, _, size, kind = struct.unpack_from("<5I", data)
        if (magic, version, kind) != (0x46546C67, 2, 0x4E4F534A):
            raise ValueError("Expected a GLB 2.0 file")
        document = json.loads(data[20:20 + size])
        parts = list(geometry(document, data, 28 + size))
        revision = hashlib.sha256(data).hexdigest()[:16]

    full_bounds = np.concatenate([bounds for _, bounds in parts])
    minimum, maximum = full_bounds.min(0), full_bounds.max(0)
    center = (minimum + maximum) / 2
    pad = 0.4
    xz_min = minimum[[0, 2]] - pad
    xz_max = maximum[[0, 2]] + pad
    span = xz_max - xz_min
    scale = pixels / max(span)
    width, height = np.ceil(span * scale).astype(int)
    image = Image.new("RGB", (width, height), "#0a0e13")
    drawing = ImageDraw.Draw(image)

    def pixel(points):
        return np.floor((points[..., [0, 2]] - xz_min) * (np.array([width, height]) / span)).astype(int)

    # Flat surfaces below the cut show the floor. Intersections with the cut reveal walls.
    for triangles, _ in parts:
        floor = (triangles[:, :, 1].max(1) < slice_y) & (np.ptp(triangles[:, :, 1], axis=1) < 0.08)
        for triangle in pixel(triangles[floor]):
            drawing.polygon([tuple(point) for point in triangle], fill="#273746")

    for triangles, _ in parts:
        offsets = triangles[:, :, 1] - slice_y
        near = (offsets.min(1) < 0) & (offsets.max(1) >= 0)
        triangles, offsets = triangles[near], offsets[near]
        if not len(triangles):
            continue
        next_points = np.roll(triangles, -1, axis=1)
        next_offsets = np.roll(offsets, -1, axis=1)
        crosses = (offsets < 0) != (next_offsets < 0)
        first, second = triangles[crosses], next_points[crosses]
        ratios = (offsets[crosses] / (offsets[crosses] - next_offsets[crosses]))[:, None]
        for segment in pixel(first + ratios * (second - first)).reshape(-1, 2, 2):
            drawing.line([tuple(point) for point in segment], fill="#7793a5", width=2)

    image.save(output.with_suffix(".png"), optimize=True)
    metadata = {
        "model": source.name, "revision": revision,
        "center": center.tolist(), "size": (maximum - minimum).tolist(),
        "bounds": [*xz_min.tolist(), *xz_max.tolist()],
    }
    output.with_suffix(".json").write_text(json.dumps(metadata, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model", type=Path)
    parser.add_argument("output", type=Path, help="Output path without an extension")
    parser.add_argument("--slice-y", type=float, default=1.2, help="Section height in GLB world coordinates")
    parser.add_argument("--pixels", type=int, default=1400, help="Pixels on the longest side")
    args = parser.parse_args()
    project(args.model, args.output, args.slice_y, args.pixels)
