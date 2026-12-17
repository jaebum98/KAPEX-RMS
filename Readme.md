# Humanoid RMS

Humanoid RMS는 KAPEX 로봇의 위치, 주행 경로, 속도 명령, 카메라 영상을 보여 주는 웹 대시보드입니다. 브라우저에서 지정한 목표와 초기 위치, 취소 요청을 ROStoTCP를 통해 ROS 2에 전달합니다.

```mermaid
flowchart LR
    Browser[브라우저 대시보드] <-->|HTTPS / Socket.IO| RMS[Humanoid RMS]
    RMS <-->|TCP JSON| Bridge[ROStoTCP]
    Bridge <-->|토픽 / 서비스| ROS[ROS 2 / Nav2]
    Camera[ROS 카메라] -->|Image| Bridge
    Bridge -->|H.264 RTP / UDP| Janus[Janus Gateway]
    Janus -->|WSS 시그널링 / WebRTC 영상| Browser
```

## 설치와 실행

### RMS 서버

**설치 위치**는 외부 관제 PC입니다. 영상을 사용하는 기본 구성에서는 Janus도 같은 PC에서 실행합니다.

Node.js와 npm을 준비한 뒤 저장소 루트에서 `Humanoid_RMS`로 이동해 npm 패키지를 설치합니다. 브라우저는 3D 지도를 표시하기 위해 WebGL을 사용합니다. 서버는 HTTPS를 시작할 때 `mySSL2/server.crt`와 `mySSL2/server.key`를 읽습니다. 관제 접속 주소에 맞는 인증서와 키를 해당 경로에 둡니다.

```bash
cd Humanoid_RMS
npm ci
node serverTest_humanoid_dashboard.js
```

서버는 현재 작업 디렉터리 기준으로 인증서, 이미지, GLB, 브라우저 라이브러리를 찾습니다. 시작 로그의 `Listening locally` 또는 `Listening on LAN`에 표시된 주소를 엽니다. 기본 포트로 실행하면 같은 PC에서는 `https://localhost:80/`, 원격 브라우저에서는 `https://<RMS_HOST>:80/`입니다.

### ROStoTCP와 Nav2

ROStoTCP의 [설정 파일](../ROStoTCP/src/ros_to_tcp/src/config.json)에서 `server`를 RMS 호스트 주소로, `port`를 RMS의 `tcpPort`로 맞춥니다. RMS는 `kapex`로 등록된 연결에 명령을 보냅니다.

RMS를 띄운 뒤 별도 터미널에서 ROStoTCP를 실행합니다. 브리지가 등록되면 대시보드의 접속 로봇 수와 온라인 상태를 확인할 수 있습니다. 실제 주행과 초기 위치 적용을 확인할 때는 Nav2와 위치추정 노드도 실행합니다.

## Dashboard 사용법

![RMS Dashboard의 실시간 위치 관제, 카메라 영상, 로봇 상태 및 목적지 전송 화면](Dashboard.png)

1. **실시간 위치 관제**에서 `3D READY`와 `ONLINE`을 확인합니다. 지도 위의 KAPEX 마커는 수신한 로봇 위치와 방향을 표시합니다. 아래 **로봇 상태 및 목적지 전송**에서 좌표와 마지막 갱신 시각을 확인할 수 있습니다.
2. 로봇의 초기 위치를 지정하려면 **Set Initial**을 누릅니다. 지도에서 실제 로봇 위치를 한 번 클릭하고, 로봇이 바라보는 방향의 지점을 한 번 더 클릭합니다. 위치추정 노드가 요청을 받으면 지도 위 KAPEX 마커가 실제 위치와 맞는지 확인합니다.
3. 목표를 보내려면 **Set Goal**을 누르고 지도에서 목적지와 도착 시 바라볼 방향을 차례로 클릭합니다. 저장된 목적지는 아래의 빠른 목적지 버튼을 누르면 바로 전송됩니다. 이름을 입력하는 경우 **Send**를 누릅니다.
4. 입력 도중에는 **Cancel** 또는 `Esc`로 선택을 닫습니다. 주행을 취소하려면 지도 선택을 마친 상태에서 **Cancel**을 누릅니다. 최종 취소 상태는 `CANCELED`로 확인합니다.

지도 범례에서 전역 경로와 MPPI 궤적의 색을 확인할 수 있습니다. 속도 표시는 Nav2의 명령값입니다. 오른쪽 **실시간 영상**에 `Live`가 표시되면 Janus 카메라 영상이 수신되고 있습니다. 지도와 로봇 위치가 어긋나면 상단의 **Map Align**을 엽니다.

## RMS 설정 파일

`_comments`에는 설정 키별 설명을 넣었습니다. Node는 실행 시작 시 설정을 읽으므로 파일을 수정한 뒤 RMS를 재시작하고 브라우저를 새로고침합니다. [config.json](config.json)

### 연결 포트와 장비 배치

| 설정 키 | 형식 · 현재값 | 연결과 맞춰야 할 설정 |
| --- | --- | --- |
| `httpsPort` | 정수 · `80` | 브라우저 → RMS. 대시보드 HTTPS와 Socket.IO가 이 포트를 공유합니다. 접속 주소는 `https://<RMS_HOST>:<httpsPort>/` 형식입니다. |
| `tcpPort` | 정수 · `443` | ROStoTCP → RMS. ROStoTCP의 `port`를 이 값으로 설정합니다. |
| `janus.wsPort` | 정수 · `8989` | 브라우저 → Janus. Janus WebSocket 설정의 `wss_port`와 맞춥니다. |
| `janus.mountPointId` | 정수 · `1` | Janus Streaming에서 시청할 영상의 ID입니다. Janus mountpoint의 `id`와 맞춥니다. |
| `location_maps` | JSON 객체 · 저장 목적지 목록 | 목적지 이름이 빠른 목적지 버튼과 입력 자동완성에 표시됩니다. |

RMS와 ROStoTCP가 같은 PC에서 실행되면 ROStoTCP의 `server`에 `127.0.0.1`을 사용합니다. ROStoTCP가 로봇 쪽 PC에서 실행되면 `server`에 관제 PC의 IP 또는 호스트명을 넣습니다. 현재 영상 페이지는 대시보드 URL의 호스트에서 Janus WSS에 접속합니다. RMS와 Janus를 관제 PC에서 실행하는 구성이라면, 로봇 쪽 ROStoTCP의 `janus_stream.host`도 관제 PC 주소로 설정합니다. 영상의 UDP 수신 포트는 ROStoTCP의 `janus_stream.rtp_port`와 Janus의 `videoport`에서 정합니다. [ROStoTCP 설정](../ROStoTCP/src/ros_to_tcp/src/config.json) · [Janus 설정 예시](janus_streaming_kapex.sample.jcfg)

포트 권한 오류가 발생하면 RMS의 두 포트를 `8443`과 `9443`처럼 서로 다른 높은 포트로 지정할 수 있습니다. 아래 예시로 바꾸면 브라우저는 `https://<RMS_HOST>:8443/`에 접속하고, ROStoTCP의 `port`는 `9443`입니다. ROStoTCP의 소스 설정을 수정한 경우 브리지를 다시 빌드한 뒤 실행합니다.

### 저장 목적지와 방향

`location_maps` 안에 목적지 이름을 키로 추가합니다. 이름은 대시보드 입력과 일치해야 하며, 값에는 ROS `map` 프레임의 좌표와 방향을 숫자로 적습니다.

| 목적지 안의 키 | 의미 |
| --- | --- |
| `x`, `y`, `z` | 목표 위치입니다. 단위는 m입니다. 제자리에서 목표 방향만 바꾸는 경우에도 해당 위치의 좌표를 지정합니다. |
| `oriz`, `oriw` | 평면 목표 방향을 나타내는 쿼터니언의 Z·W 성분입니다. yaw가 라디안이면 각각 `sin(yaw / 2)`, `cos(yaw / 2)`입니다. X·Y 성분은 RMS에서 `0`으로 보냅니다. |
| `from`, `to`, `via`, `yaw` | 기존 목적지에 포함된 출발지·도착지·경유점·방향 기록입니다. 현재 목표 명령은 `x`, `y`, `z`, `oriz`, `oriw`로 단일 목적지를 전달합니다. |

보낼 방향을 바꾸려면 `oriz`와 `oriw`를 함께 계산합니다. 0°는 `0`과 `1`, +90°는 둘 다 약 `0.70710678`입니다. 아래 JSON은 +90° 목적지 한 개를 넣은 로컬 테스트용 예시입니다. 기존 설정에 목적지를 추가할 때는 `location_maps` 안의 항목만 추가하고, 좌표는 사용 중인 지도에 맞게 입력합니다.

```json
{
  "httpsPort": 8443,
  "tcpPort": 9443,
  "janus": {
    "wsPort": 8989,
    "mountPointId": 1
  },
  "location_maps": {
    "Example Goal": {
      "x": 1.0,
      "y": 2.0,
      "z": 0.0,
      "oriz": 0.7071067811865476,
      "oriw": 0.7071067811865476
    }
  }
}
```

### 설정 적용 확인

1. `Humanoid_RMS`에서 `node -e 'require("./config.json"); console.log("RMS config OK")'`로 JSON 형식을 확인합니다.
2. RMS를 재시작하고 시작 로그의 HTTPS 주소와 TCP 포트를 확인합니다. 대시보드를 새로고침해 새 목적지 버튼이 나타나는지 봅니다.
3. ROStoTCP를 실행해 대시보드에서 로봇이 온라인으로 표시되는지 확인합니다. 시뮬레이터에서 저장 목적지를 선택하고 `ros2 topic echo --once /goal_pose`로 `header.frame_id`, `position`, `orientation`을 확인합니다. 메시지를 보낼 전에 `echo`를 별도 터미널에서 먼저 실행합니다.
4. Janus 값을 변경한 경우 `/video-stream`의 화면에 나오는 WSS 주소와 mountpoint ID를 실제 Janus 설정과 대조합니다.

## 명령과 상태가 오가는 방식

[서버](serverTest_humanoid_dashboard.js)는 브라우저의 Socket.IO 이벤트를 받아 연결된 브리지로 JSON 명령을 보냅니다. TCP 메시지에는 식별값 `206`과 JSON 바이트 길이를 담은 6바이트 리틀 엔디언 헤더가 붙습니다. 서버는 수신 조각을 누적해 프레임 단위로 처리합니다.

| 대시보드 조작 | Socket.IO 이벤트 | ROStoTCP 명령 | ROS 2 연결 |
| --- | --- | --- | --- |
| 저장된 목적지 선택 또는 입력 | `send_goal` | `reqGoal` | `/goal_pose` (`geometry_msgs/msg/PoseStamped`) |
| **Set Goal**로 지도에서 목표 선택 | `send_clicked_goal` | `reqGoal` | `/goal_pose` |
| **Set Initial**로 지도에서 초기 위치 선택 | `send_clicked_initial_pose` | `reqInitialPose` | `/initialpose` (`geometry_msgs/msg/PoseWithCovarianceStamped`) |
| **Cancel**로 주행 취소 요청 | `cancel_goal` | `reqCancelGoal` | `/navigate_to_pose/_action/cancel_goal` 서비스 |

지도에서 목표나 초기 위치를 지정할 때 첫 클릭으로 위치를, 두 번째 클릭으로 로봇이 바라볼 방향을 선택합니다. 입력 중 **Cancel** 또는 **Esc**는 진행 중인 클릭 입력을 닫습니다. 목표와 초기 위치는 `map` 프레임으로 발행됩니다. `/initialpose`를 받아 실제 위치를 갱신하는 노드는 운영 환경의 위치추정 구성에서 확인합니다.

서버는 `pose_command_result`로 목표·초기 위치의 TCP 전달 결과를 알려줍니다. 목표 전달에 성공하면 `goal_pose`를 내보내 마커를 표시합니다. `cancel_goal_result`는 취소 요청의 TCP 전달 결과이고, 목표 마커는 브리지의 주행 상태가 `CANCELED`로 바뀌었을 때 숨겨집니다. Nav2 결과는 액션 상태와 ROStoTCP 로그에서 확인합니다.

| ROStoTCP → RMS 메시지 | 브라우저에서 사용하는 정보 |
| --- | --- |
| `CONNECT` | 로봇 이름 등록과 접속 상태 갱신 |
| `STATUS` | 지도 위 로봇 위치·방향과 주행 상태 표시. 위치가 유효하지 않으면 지도 마커가 숨겨집니다. |
| `NAV_TELEMETRY` | 전역 경로, MPPI 지역 궤적, 속도 명령 표시 |
| `GOAL_POSE` | `/goal_vis`에서 받은 목표 자세를 지도에 표시 |

브리지는 기본적으로 `/liorf_localization/mapping/odometry`에서 위치를, `/nav_status`에서 주행 상태를 받습니다. 텔레메트리는 `/plan`, `/trajectories`, `/orin/navigation/cmd_vel`을 구독하며, 위치와 경로의 좌표 변환에 `map` TF를 사용합니다. `/trajectories`는 MPPI 시각화가 활성화된 구성에서 확인합니다. 토픽 이름은 `nav_telemetry.global_path_topic`, `nav_telemetry.mppi_markers_topic`, `nav_telemetry.cmd_vel_topic` 파라미터로 바꿀 수 있습니다. [브리지의 텔레메트리 코드](../ROStoTCP/src/ros_to_tcp/src/navigationTelemetry.cpp)

RMS는 `map` 프레임의 텔레메트리를 연결별로 저장하고 `nav_update`로 화면에 보냅니다. 전역 경로는 다음 갱신이나 연결 해제까지 유지됩니다. 지역 궤적과 속도는 새 값이 들어오지 않으면 각각 900ms와 750ms 뒤에 사라집니다. 속도 표시는 ROS 2 속도 명령의 선속도와 각속도를 보여 줍니다. [경로·속도 표시 코드](public/navigation-overlay.js)

## 3D 지도와 좌표 보정

[메인 화면](views/index_humanoid_dashboard.ejs)은 `images/L8_1F_preview.png`를 먼저 표시합니다. 3D 로딩이 끝나면 [미리보기 메타데이터](images/L8_1F_preview.json)의 `model`에 지정된 GLB로 전환합니다. 현재 맵은 `models/L8_1F_MAP_2_lab_added.glb`이며, 두 화면의 로봇 모델은 `models/KAPEX1p5_flat_foot_joint.glb`입니다.

### Map Align 사용법

![지도 GLB 위에 녹색 PCD 점군을 겹쳐 본 화면과 오른쪽 Alignment 입력란](MapAlign.png)

1. Dashboard 상단의 **Map Align**을 누릅니다. 지도의 `GLB ready`와 녹색 점군의 `PCD ready`를 확인합니다. 이 화면은 지도 GLB와 `models/GlobalMap_sample_120k.pcd`를 함께 표시합니다.
2. 오른쪽 **Alignment**에서 `offset.x`와 `offset.z`로 점군의 평면 위치를 옮기고, `yaw(rad)`로 방향을 맞춥니다. 먼 기준점으로 갈수록 간격 차이가 커지면 `scale`을 조정합니다. `offset.y`는 높이를 조정하고, `move step`은 키보드 이동 한 번의 크기를 정합니다.
3. 입력값을 바꾼 뒤 **Apply**를 누릅니다. 한 지점만 맞추면 회전이나 크기 오차가 남을 수 있으므로, 떨어져 있는 벽 모서리나 복도 끝처럼 두 지도에서 식별하기 쉬운 기준점을 함께 대조합니다.
4. **Save**를 누르고 **Output**에 `saved`가 표시되면 **Dashboard**로 돌아갑니다. 같은 브라우저에서 지도 위 로봇 위치와 경로가 맞는지 확인합니다. **Copy**는 현재 보정값을 JSON으로 복사하고, **Reset**은 조정값을 기본값으로 되돌립니다. 기본값을 계속 쓰려면 **Reset** 후 **Save**를 누릅니다.

보정값은 현재 브라우저의 `localStorage`에 `humanoidMapAlignment`로 저장되며 Dashboard를 열거나 새로고침할 때 적용됩니다. 브라우저나 접속 주소·포트가 바뀌면 해당 환경에서 보정값을 저장합니다.

| 키 | 기능 |
| --- | --- |
| 방향키 | X·Z 평면 이동 |
| `R` / `F` | 높이 조정 |
| `Q` / `E` | yaw 조정 |
| `Z` / `X` | scale 조정 |
| `Shift` / `Alt` | 조정 폭을 각각 5배 / 0.2배로 변경 |
| `S` | 보정값 저장 |
| `C` | 보정값 복사 |

ROS 좌표의 X·Y는 Three.js의 X·−Z에 대응하고, ROS의 Z는 화면 높이축인 Three.js의 Y로 들어갑니다. 대시보드는 여기에 스케일·회전·오프셋과 GLB 중심 보정을 적용합니다. 목표를 클릭할 때는 고정 바닥 평면에서 위치를 구하고 XZ 역변환을 적용해 ROS `map` 좌표로 되돌립니다.

### 지도와 모델 다시 생성하기

지도 USD를 교체할 때는 RMS 디렉터리에서 새 GLB를 생성한 뒤 미리보기 PNG와 JSON을 갱신합니다. 미리보기 스크립트에는 NumPy와 Pillow가 필요하며, Ubuntu에서는 `sudo apt-get install python3-numpy python3-pil`로 설치할 수 있습니다. 단면 높이를 조절하려면 미리보기 명령에 `--slice-y` 값을 지정합니다.

```bash
blender --background --factory-startup --python-exit-code 1 --python scripts/convert_usd_to_glb.py -- \
  --input /absolute/path/to/map.usd \
  --output models/L8_1F_MAP_2_lab_added.glb
python3 scripts/project_map_preview.py models/L8_1F_MAP_2_lab_added.glb images/L8_1F_preview
```

KAPEX 로봇을 변환할 때는 `configuration/`의 참조 레이어가 함께 있는 원본 폴더를 사용합니다. `--decimate-ratio`는 웹 표시용 로봇 모델의 밀도가 높은 메시를 줄입니다.

```bash
KAPEX_USD=/absolute/path/to/KAPEX1p5_flat_foot_joint/KAPEX1p5_flat_foot_joint.usd
blender --background --factory-startup --python-exit-code 1 --python scripts/convert_usd_to_glb.py -- \
  --input "$KAPEX_USD" \
  --output models/KAPEX1p5_flat_foot_joint.glb \
  --decimate-ratio 0.16
```

## Janus 카메라 영상

ROStoTCP는 `sensor_msgs/msg/Image`를 받아 OpenCV와 GStreamer로 H.264 RTP를 만들어 Janus에 보냅니다. 메인 화면은 `/video-stream`을 iframe으로 엽니다. 이 페이지가 RMS와 같은 호스트의 Janus WSS에 접속하고, `session.watch()`로 Streaming mountpoint를 시청합니다. Janus에서 받은 WebRTC 영상 트랙은 `<video>`에 연결됩니다. `localhost`로 대시보드를 열면 Janus 접속에는 `127.0.0.1`을 사용합니다. [영상 페이지](views/janus_streaming_robot1.ejs)

### 설치와 설정

Ubuntu에서 Janus 호스트에는 Janus를 설치하고, ROStoTCP 호스트에는 GStreamer와 H.264 인코더를 설치합니다. 두 역할이 같은 PC에 있으면 그 PC에 모두 설치합니다.

```bash
# Janus 호스트
sudo apt-get update
sudo apt-get install -y janus

# ROStoTCP 호스트
sudo apt-get update
sudo apt-get install -y gstreamer1.0-tools gstreamer1.0-plugins-ugly gstreamer1.0-plugins-bad gstreamer1.0-libav
gst-inspect-1.0 x264enc
```

Janus 설정 스크립트의 `RMS_CERT`와 `RMS_KEY`를 서버에서 사용하는 실제 인증서 경로로 맞춥니다. 아래 명령을 Janus 호스트의 `Humanoid_RMS`에서 실행할 때 `LAN_PREFIX`를 브라우저의 접속 IP 접두사로 바꿉니다. 이 인자는 Janus WebSocket ACL에 들어가는 접두사입니다. [Janus 설정 스크립트](scripts/configure_janus_kapex.sh)

```bash
LAN_PREFIX=192.0.2.
sudo bash scripts/configure_janus_kapex.sh "$LAN_PREFIX"
```

스크립트는 `/etc/janus`의 WebSocket·Streaming 설정을 `.bak.<timestamp>`로 백업하고, RMS 인증서와 키를 복사합니다. WSS `8989/TCP`를 켜고, ACL에 루프백·Docker 접두사·지정한 관제망 접두사를 반영합니다. 기존 ID `1`을 `kapex-camera` H.264 입력으로 교체한 뒤 Janus를 재시작합니다. 직접 설정할 때는 [Streaming 설정 예시](janus_streaming_kapex.sample.jcfg)를 참고합니다.

| 설정하는 곳 | 일치시킬 값 |
| --- | --- |
| RMS `janus.wsPort`와 Janus `wss_port` | 브라우저의 WSS 포트, 기본 `8989/TCP` |
| RMS `janus.mountPointId`와 Janus `id` | 시청할 mountpoint, 기본 `1` |
| ROStoTCP `janus_stream.rtp_port`와 Janus `videoport` | 카메라 RTP 입력 포트, 기본 `5004/UDP` |
| ROStoTCP GStreamer `rtph264pay`와 Janus `videopt` | H.264 RTP 페이로드 타입, `96` |
| ROStoTCP `janus_stream.host` | Janus 호스트 주소. 같은 호스트에서는 `127.0.0.1`을 사용합니다. |

ROStoTCP에서 `janus_stream.enabled`를 켜고 `janus_stream.image_topic`을 실제 카메라 토픽과 맞춥니다. 현재 예시는 `/isaac/camera/internal/color/image`입니다. 브리지는 `fps`, `width`, `height`, `bitrate_kbps` 설정에 맞춰 송출합니다. `webrtc-adapter`는 브라우저에서 `janus.js`보다 먼저 로드되며 `npm ci`로 설치됩니다.

### 동작 확인

```bash
ss -ltnup | grep -E '8989|5004'
journalctl -u janus --no-pager -n 80
ros2 topic info -v /isaac/camera/internal/color/image
```

Janus 호스트에서 WSS `8989/TCP`와 RTP `5004/UDP`가 열려 있는지 확인합니다. 브라우저 개발자 도구에서 `/video-stream`의 WebSocket 연결을 확인하고, Janus 로그에서 `kapex-camera`가 RTP를 받는지 봅니다. 영상 트랙이 도착하면 화면에 `Live`가 표시됩니다.

## 문제 해결

| 증상 | 확인할 곳 |
| --- | --- |
| Node 실행 시 인증서 파일 오류 | `Humanoid_RMS`에서 실행했는지와 `mySSL2/server.crt`, `mySSL2/server.key` 경로를 확인합니다. |
| 대시보드 접속 실패 | Node 시작 로그의 HTTPS URL, `httpsPort`, 브라우저에서 인증서 호스트 이름을 확인합니다. |
| 로봇이 OFFLINE | ROStoTCP의 `server`, `port`, `robotName`을 확인하고 TCP 접속 및 등록 로그를 봅니다. |
| 로봇은 연결됐지만 지도 위치가 없음 | `/liorf_localization/mapping/odometry`가 발행되는지, odometry 프레임을 `map`으로 변환할 TF가 있는지 확인합니다. |
| 목표는 전달됐지만 주행하지 않음 | `ros2 topic info -v /goal_pose`와 `ros2 action info /navigate_to_pose`로 구독 노드와 액션 서버를 확인합니다. |
| Map Align에서 `PCD failed` | `models/GlobalMap_sample_120k.pcd` 경로와 브라우저 Network 응답을 확인합니다. |
| `Janus JS missing` 또는 `adapter is not defined` | `videoroom/janus.js`, `videoroom/videoroom.js`, npm으로 설치한 `webrtc-adapter`의 응답을 확인합니다. |
| `Janus pending` / `Janus failed` | Janus WSS 포트, TLS 인증서, `ws_acl`, mountpoint ID를 확인합니다. 프록시를 거치면 Janus 로그에 표시되는 클라이언트 주소를 확인합니다. |
| Janus에 접속했지만 화면이 검음 | ROS 이미지 발행, ROStoTCP의 인코더 로그, Janus의 UDP RTP 입력 순으로 확인합니다. |
