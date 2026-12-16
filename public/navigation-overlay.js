import * as THREE from "three";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";

export function createNavigationOverlay(scene, toScene, velocityText, velocityReadout) {
  const velocityFields = ["x", "y", "yaw"].map((axis) => velocityReadout.querySelector(`[data-velocity="${axis}"]`));
  const layers = {};
  for (const [kind, color, linewidth, order] of [
    ["global", 0x46a8ff, 3, 11],
    ["local", 0xffa642, 4, 12]
  ]) {
    const material = new LineMaterial({ color, linewidth, transparent: true, depthTest: false, depthWrite: false });
    const line = new Line2(new LineGeometry(), material);
    line.renderOrder = order;
    line.visible = false;
    scene.add(line);
    layers[kind] = line;
  }

  const arrowDirection = new THREE.Vector3();
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 1, 0x67f3ca);
  for (const object of [arrow.line, arrow.cone]) {
    object.material.depthTest = false;
    object.material.depthWrite = false;
    object.material.transparent = true;
    object.renderOrder = 14;
  }
  arrow.visible = false;
  scene.add(arrow);

  const rotationArrows = [-1, 1].map((sign) => {
    const point = (angle, radius) => new THREE.Vector3(Math.cos(angle) * radius, 0, -Math.sin(angle) * radius);
    const start = -Math.PI / 3;
    const end = start + sign * 1.55;
    const vertices = Array.from({ length: 20 }, (_, i) => point(start + (end - start) * i / 19, 1.52));
    vertices.push(point(end - sign * 0.18, 1.36), point(end, 1.52), point(end - sign * 0.18, 1.68));
    const material = new THREE.LineBasicMaterial({
      color: 0x67f3ca, depthTest: false, depthWrite: false, transparent: true
    });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(vertices), material);
    line.visible = false;
    line.renderOrder = 14;
    scene.add(line);
    return line;
  });

  const current = {};
  function drawPath(kind, points) {
    const line = layers[kind];
    line.visible = points.length >= 2;
    if (!line.visible) return;
    const positions = points.flatMap(([x, y]) => {
      const point = toScene(x, y, 0);
      return [point.x, 0.12, point.z];
    });
    const geometry = new LineGeometry();
    geometry.setPositions(positions);
    line.geometry.dispose();
    line.geometry = geometry;
  }

  function showVelocity(command) {
    if (!command) {
      velocityFields.forEach((field) => { field.textContent = "—"; });
      velocityReadout.removeAttribute("title");
      velocityText.textContent = "수신 대기";
      velocityText.removeAttribute("title");
      return;
    }
    const [vx, vy, wz] = [command.x, command.y, command.yaw].map((value) => value.toFixed(2));
    const turn = command.yaw > 0 ? " ↺" : command.yaw < 0 ? " ↻" : "";
    velocityFields[0].textContent = vx;
    velocityFields[1].textContent = vy;
    velocityFields[2].textContent = wz;
    velocityText.textContent = `vx ${vx} · vy ${vy} m/s · wz ${wz} rad/s${turn}`;
    velocityReadout.title = command.topic;
    velocityText.title = command.topic;
  }

  function clear(kind) {
    delete current[kind];
    if (layers[kind]) layers[kind].visible = false;
    if (kind === "velocity") {
      showVelocity(null);
      arrow.visible = false;
      rotationArrows.forEach((line) => { line.visible = false; });
    }
  }

  return {
    update(updates) {
      const now = performance.now();
      for (const [kind, { value, remainingMs }] of Object.entries(updates)) {
        const until = remainingMs === null ? Infinity : now + remainingMs;
        if (until <= now) continue;
        current[kind] = { value, until };
        if (layers[kind]) drawPath(kind, value);
        if (kind === "velocity") showVelocity(value);
      }
    },
    clear() {
      Object.keys(current).forEach(clear);
    },
    animate(robot) {
      const now = performance.now();
      for (const [kind, { until }] of Object.entries(current)) {
        if (until <= now) clear(kind);
      }
      const command = current.velocity && current.velocity.value;
      const speed = command ? Math.hypot(command.x, command.y) : 0;
      arrow.visible = robot.visible && speed > 0.001;
      if (arrow.visible) {
        const direction = robot.rotation.y + Math.atan2(command.y, command.x);
        arrowDirection.set(Math.cos(direction), 0, -Math.sin(direction));
        arrow.position.set(robot.position.x, 0.22, robot.position.z).addScaledVector(arrowDirection, 0.45);
        arrow.setDirection(arrowDirection);
        arrow.setLength(Math.min(4, 0.55 + speed * 4), 0.32, 0.22);
      }
      for (const [index, line] of rotationArrows.entries()) {
        line.visible = robot.visible && !!command && (index === 0 ? command.yaw < -0.001 : command.yaw > 0.001);
        if (line.visible) line.position.set(robot.position.x, 0.24, robot.position.z);
      }
    }
  };
}
