import argparse
import os
import sys

import bpy


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()


def import_usd(path, flatten_instances=False):
    if not os.path.exists(path):
        raise FileNotFoundError(path)

    # USD 참조 레이어는 루트 파일의 상대 경로로 읽습니다.
    if bpy.ops.wm.usd_import(filepath=path, support_scene_instancing=not flatten_instances) != {"FINISHED"}:
        raise RuntimeError(f"USD import failed: {path}")


def simplify_meshes(ratio):
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or len(obj.data.polygons) < 2_000:
            continue
        modifier = obj.modifiers.new(name="Web Mesh Decimation", type="DECIMATE")
        modifier.ratio = ratio


def export_glb(path, apply_modifiers=False):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)

    result = bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        export_apply=apply_modifiers,
        export_yup=True,
    )
    if result != {"FINISHED"}:
        raise RuntimeError(f"GLB export failed: {path}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument(
        "--decimate-ratio", type=float,
        help="Flatten USD instances and retain this fraction of triangles in dense meshes (0 < ratio <= 1)",
    )
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if args.decimate_ratio is not None and not 0 < args.decimate_ratio <= 1:
        parser.error("--decimate-ratio must be greater than 0 and at most 1")

    print(f"[convert_usd_to_glb] input: {args.input}")
    print(f"[convert_usd_to_glb] output: {args.output}")

    clear_scene()
    import_usd(args.input, flatten_instances=args.decimate_ratio is not None)
    mesh_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    if not mesh_objects:
        raise RuntimeError("The USD contains no visible mesh objects. Check its referenced layers.")
    if args.decimate_ratio is not None:
        simplify_meshes(args.decimate_ratio)

    object_count = len(bpy.data.objects)
    mesh_count = len(bpy.data.meshes)
    material_count = len(bpy.data.materials)
    print(f"[convert_usd_to_glb] imported objects={object_count}, meshes={mesh_count}, materials={material_count}")

    export_glb(args.output, apply_modifiers=args.decimate_ratio is not None)
    print("[convert_usd_to_glb] done")


if __name__ == "__main__":
    main()
