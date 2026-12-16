const net = require("net");
const express = require("express");
const fs = require("fs");
const os = require("os");

const app = express();
const options = {
  key: fs.readFileSync("./mySSL2/server.key"),
  cert: fs.readFileSync("./mySSL2/server.crt")
};
const httpsServer = require("https").createServer(options, app);
const io = require("socket.io")(httpsServer);

const robotNames = [];
const pool = [];
const jsonConfig = require("./config.json");
const locationMaps = jsonConfig.location_maps || {};
const tcpPort = Number(jsonConfig.tcpPort);
const httpsPort = Number(jsonConfig.httpsPort);

const mapPreview = require("./images/L8_1F_preview.json");
const robotModelUrl = "/models/KAPEX1p5_flat_foot_joint.glb";
const navigationBySocket = new Map();
const navigationLifetime = { global: null, local: 900, velocity: 750 };

function dashboardRobotName(name) {
  return name === "g1" ? "kapex" : name;
}

function navigationUpdates(content) {
  const updates = {};
  const mapPoint = (point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
  if (content.frame_id !== "map") return updates;
  for (const kind of ["global", "local"]) {
    const points = content[kind];
    if (Array.isArray(points) && points.length <= 2048 && points.every(mapPoint)) {
      updates[kind] = points;
    }
  }
  const command = content.velocity;
  if (command && [command.x, command.y, command.yaw].every(Number.isFinite) &&
      typeof command.topic === "string" && command.topic.length <= 255) {
    updates.velocity = command;
  }
  return updates;
}

function storeNavigation(socket, content) {
  const name = robotNames[pool.indexOf(socket)];
  if (!name || !content) return;
  const entries = Object.entries(navigationUpdates(content));
  if (entries.length === 0) return;
  const latest = navigationBySocket.get(socket) || {};
  const now = Date.now();
  for (const [kind, value] of entries) {
    const lifetime = navigationLifetime[kind];
    latest[kind] = { value, expires: lifetime === null ? null : now + lifetime };
  }
  navigationBySocket.set(socket, latest);
  io.volatile.emit("nav_update", snapshotNavigation(name, latest, entries.map(([kind]) => kind)));
}

function snapshotNavigation(robot, latest, kinds = Object.keys(latest)) {
  const now = Date.now();
  const updates = {};
  for (const kind of kinds) {
    const { value, expires } = latest[kind];
    const remainingMs = expires === null ? null : expires - now;
    if (remainingMs === null || remainingMs > 0) updates[kind] = { value, remainingMs };
  }
  return { robot, updates };
}

function getLanAddress() {
  const interfaces = os.networkInterfaces();
  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal && !address.address.startsWith("172.")) {
        return address.address;
      }
    }
  }

  for (const addresses of Object.values(interfaces)) {
    for (const address of addresses || []) {
      if (address.family === "IPv4" && !address.internal) {
        return address.address;
      }
    }
  }

  return "localhost";
}

function emitRobotState() {
  io.emit("robotConnect", robotNames.length);
  io.emit("updateSelector", robotNames);
  io.emit("activatebutton", robotNames);
}

function writeRobotByName(robotName, payload) {
  const socketIndex = robotNames.indexOf(robotName);
  if (socketIndex < 0 || !pool[socketIndex].writable) return false;
  writeRobotPacket(pool[socketIndex], payload);
  return true;
}

function writeRobotPacket(socket, payload) {
  const body = Buffer.from(JSON.stringify(payload));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(206, 0);
  header.writeUInt32LE(body.length, 2);
  socket.write(Buffer.concat([header, body]));
}

function readFiniteNumber(value) {
  if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function yawToQuaternion(yaw) {
  return {
    x: 0.0,
    y: 0.0,
    z: Math.sin(yaw / 2),
    w: Math.cos(yaw / 2)
  };
}

function normalizeClickedPose(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const x = readFiniteNumber(payload.x);
  const y = readFiniteNumber(payload.y);
  const z = payload.z === undefined ? 0 : readFiniteNumber(payload.z);
  const yaw = readFiniteNumber(payload.yaw);

  if (x === null || y === null || z === null || yaw === null) return null;

  return { x, y, z, yaw };
}

// /goal_vis에서 온 자세를 화면의 마커 형식으로 맞춤
function normalizeTopicGoalPose(payload) {
  const x = readFiniteNumber(payload && payload.x);
  const y = readFiniteNumber(payload && payload.y);
  const z = readFiniteNumber(payload && payload.z);
  const orix = readFiniteNumber(payload && payload.orix);
  const oriy = readFiniteNumber(payload && payload.oriy);
  const oriz = readFiniteNumber(payload && payload.oriz);
  const oriw = readFiniteNumber(payload && payload.oriw);

  if (x === null || y === null) return null;

  return {
    x,
    y,
    z: z === null ? 0.0 : z,
    orix: orix === null ? 0.0 : orix,
    oriy: oriy === null ? 0.0 : oriy,
    oriz: oriz === null ? 0.0 : oriz,
    oriw: oriw === null ? 1.0 : oriw,
    frame_id: payload && payload.frame_id ? String(payload.frame_id) : "map"
  };
}

function removeRobotSocket(socket, reason, error) {
  const exitSocket = pool.findIndex((item) => item === socket);
  if (exitSocket < 0) {
    console.log("socket is not match");
    return;
  }

  const robotName = robotNames[exitSocket];
  navigationBySocket.delete(socket);
  pool.splice(exitSocket, 1);
  robotNames.splice(exitSocket, 1);

  console.log(`${reason}, pool.length`, pool.length, "robotname", robotNames, "exitSocket " + exitSocket);
  if (error) console.error("client occured " + reason + " >> ", error);

  for (const s of pool) {
    writeRobotPacket(s, { message: robotName + " is out." });
  }

  io.emit("message", robotName + " is disconnected.");
  io.emit("nav_clear", robotName);
  emitRobotState();
}

const tcpserver = net.createServer();

tcpserver.on("connection", function(socket) {
  let pending = Buffer.alloc(0);
  let lastNavigationStatus;
  socket.on("data", (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= 6) {
      const length = pending.readUInt32LE(2);
      if (pending.readUInt16LE(0) !== 206 || length > 512 * 1024) {
        socket.destroy();
        return;
      }
      if (pending.length < length + 6) return;
      const body = pending.toString("utf8", 6, length + 6);
      pending = pending.subarray(length + 6);
      try {
        handleData(JSON.parse(body));
      } catch (err) {
        console.warn("Invalid robot packet", err.message);
      }
    }
  });

  function handleData(data) {
    try {
      const d = data;
      switch (d.type) {
        case "CONNECT":
          if (pool.includes(socket) || !d.content || typeof d.content.lk !== "string" || !d.content.lk) break;
          pool.push(socket);
          robotNames.push(dashboardRobotName(d.content.lk));
          console.log(pool.findIndex((item) => item === socket));
          console.log(robotNames);
          emitRobotState();
          break;
        case "CHAT":
          for (const s of pool) writeRobotPacket(s, d.content);
          break;
        case "STATUS":
          try {
            d.content.lk = dashboardRobotName(d.content.lk);
            io.emit("message", JSON.stringify(d.content));
            if (d.content.navstatus === "CANCELED" && lastNavigationStatus !== "CANCELED") {
              io.emit("goal_cancelled", { robot: d.content.lk });
            }
            lastNavigationStatus = d.content.navstatus;
          } catch (err) {
            console.log("error in status: " + data);
          }
          break;
        case "NAV_TELEMETRY":
          storeNavigation(socket, d.content);
          break;
        case "GOAL_POSE":
          try {
            const topicGoalPose = normalizeTopicGoalPose(d.content);
            if (topicGoalPose) {
              io.emit("goal_pose", {
                name: "Topic Goal",
                pose: topicGoalPose
              });
              io.emit("message", JSON.stringify({
                event: "goal_pose_topic",
                x: topicGoalPose.x,
                y: topicGoalPose.y,
                z: topicGoalPose.z,
                frame_id: topicGoalPose.frame_id
              }));
            }
          } catch (err) {
            console.log("error in goal pose topic: " + data);
          }
          break;
      }
    } catch (err) {
      console.log("error in parsing: " + data);
    }
  }

  socket.on("error", function(e) {
    removeRobotSocket(socket, "error", e);
  });

  socket.on("end", function(e) {
    removeRobotSocket(socket, "end", e);
  });

  socket.on("close", function(e) {
    if (pool.includes(socket)) removeRobotSocket(socket, "close", e);
  });
});

tcpserver.listen(tcpPort, function() {
  console.log("listening " + tcpPort);
});

app.set("view engine", "ejs");
app.set("views", __dirname + "/views");
app.use("/images", express.static("images"));
app.use("/models", express.static("models"));
app.use("/dashboard", express.static(__dirname + "/public"));
app.use("/vendor/three", express.static("node_modules/three"));
app.use("/vendor/webrtc-adapter", express.static("node_modules/webrtc-adapter/out"));
app.use("/videoroom", express.static("videoroom"));

app.get("/", (req, res) => {
  res.render("index_humanoid_dashboard", {
    locations: Object.keys(locationMaps),
    mapPreview,
    robotModelUrl
  });
});

app.get("/calibrate-map", (req, res) => {
  res.render("map_calibration", { mapPreview, robotModelUrl });
});

app.get("/video-stream", (req, res) => {
  res.render("janus_streaming_robot1", {
    janus: jsonConfig.janus || {}
  });
});

app.get("/imagetransform", (req, res) => {
  res.render("imagetransform", { robotNames });
});

io.on("connection", (socket) => {
  io.emit("usercount", io.engine.clientsCount);
  emitRobotState();
  for (const [robotSocket, latest] of navigationBySocket) {
    socket.emit("nav_update", snapshotNavigation(robotNames[pool.indexOf(robotSocket)], latest));
  }

  socket.on("message", (msg) => {
    console.log("Message received: " + msg);
    io.emit("message", msg);
  });

  socket.on("reqRosCmd", (msg) => {
    let req1;
    try {
      req1 = JSON.parse(msg);
      console.log(req1);
      console.log("pool size =" + pool.length);

      if (req1.index === 0) writeRobotByName("kapex", req1);
    } catch (err) {
      console.log(err);
      console.log("error: msg =  " + msg + ", req1.index = " + (req1 && req1.index));
    }
  });

  socket.on("reqStatus", (msg) => {
    let req1;
    try {
      req1 = JSON.parse(msg);
      if (req1.index === 0) writeRobotByName("kapex", req1);
    } catch (err) {
      console.log("error: msg =  " + msg + ", req1.index = " + (req1 && req1.index));
    }
  });

  socket.on("send_goal", (msg) => {
    try {
      const targetText = JSON.parse(msg);
      if (typeof targetText !== "string" || !Object.prototype.hasOwnProperty.call(locationMaps, targetText)) {
        socket.emit("pose_command_result", {
          ok: false,
          type: "saved_goal",
          message: "Unknown destination"
        });
        return;
      }

      const targetCoord = locationMaps[targetText];
      const sent = writeRobotByName("kapex", {
        command: "reqGoal",
        robot: "kapex",
        goalpoint: {
          goal_posx: targetCoord.x,
          goal_posy: targetCoord.y,
          goal_posz: targetCoord.z,
          goal_orix: 0.0,
          goal_oriy: 0.0,
          goal_oriz: targetCoord.oriz,
          goal_oriw: targetCoord.oriw
        }
      });
      socket.emit("pose_command_result", {
        ok: sent,
        type: "saved_goal",
        name: targetText,
        message: sent ? `Goal sent to ROStoTCP: ${targetText}` : "Robot kapex is not connected"
      });
      if (sent) {
        io.emit("goal_pose", { name: targetText, pose: targetCoord });
      }
    } catch (e) {
      console.error(e);
      socket.emit("pose_command_result", { ok: false, type: "saved_goal", message: "Goal request failed" });
    }
  });

  socket.on("send_clicked_goal", (msg) => {
    try {
      const clickedPose = normalizeClickedPose(JSON.parse(msg));
      if (!clickedPose) {
        socket.emit("pose_command_result", { ok: false, type: "goal", message: "Invalid clicked goal pose" });
        return;
      }

      const q = yawToQuaternion(clickedPose.yaw);
      const robotPayload = {
        command: "reqGoal",
        robot: "kapex",
        goalpoint: {
          goal_posx: clickedPose.x,
          goal_posy: clickedPose.y,
          goal_posz: clickedPose.z,
          goal_orix: q.x,
          goal_oriy: q.y,
          goal_oriz: q.z,
          goal_oriw: q.w
        }
      };

      const sent = writeRobotByName("kapex", robotPayload);
      socket.emit("pose_command_result", {
        ok: sent,
        type: "goal",
        message: sent ? "Clicked goal sent to ROStoTCP" : "Robot kapex is not connected"
      });

      if (sent) {
        io.emit("goal_pose", {
          name: "Clicked Goal",
          pose: {
            x: clickedPose.x,
            y: clickedPose.y,
            z: clickedPose.z,
            yaw: clickedPose.yaw,
            oriz: q.z,
            oriw: q.w
          }
        });
      }
    } catch (e) {
      console.error(e);
      socket.emit("pose_command_result", { ok: false, type: "goal", message: "Clicked goal parse failed" });
    }
  });

  socket.on("send_clicked_initial_pose", (msg) => {
    try {
      const clickedPose = normalizeClickedPose(JSON.parse(msg));
      if (!clickedPose) {
        socket.emit("pose_command_result", { ok: false, type: "initialpose", message: "Invalid clicked initial pose" });
        return;
      }

      const q = yawToQuaternion(clickedPose.yaw);
      const robotPayload = {
        command: "reqInitialPose",
        robot: "kapex",
        initialpose: {
          posx: clickedPose.x,
          posy: clickedPose.y,
          posz: clickedPose.z,
          orix: q.x,
          oriy: q.y,
          oriz: q.z,
          oriw: q.w
        }
      };

      const sent = writeRobotByName("kapex", robotPayload);
      socket.emit("pose_command_result", {
        ok: sent,
        type: "initialpose",
        message: sent ? "Clicked initial pose sent to ROStoTCP" : "Robot kapex is not connected"
      });
    } catch (e) {
      console.error(e);
      socket.emit("pose_command_result", { ok: false, type: "initialpose", message: "Clicked initial pose parse failed" });
    }
  });

  socket.on("cancel_goal", () => {
    try {
      const robotPayload = {
        command: "reqCancelGoal",
        robot: "kapex"
      };

      const sent = writeRobotByName("kapex", robotPayload);
      socket.emit("cancel_goal_result", {
        ok: sent,
        message: sent ? "Cancel goal request sent to ROStoTCP" : "Robot kapex is not connected"
      });
    } catch (e) {
      console.error(e);
      socket.emit("cancel_goal_result", { ok: false, message: "Cancel goal request failed" });
    }
  });
});

httpsServer.listen(httpsPort, "0.0.0.0", function() {
  const lanAddress = getLanAddress();
  console.log("Listening locally on https://localhost:" + httpsPort + "/");
  console.log("Listening on LAN at https://" + lanAddress + ":" + httpsPort + "/");
});
