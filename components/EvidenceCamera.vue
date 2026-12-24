<template>
  <div class="space-y-2">
    <div v-if="!captured" class="overflow-hidden rounded-lg border border-ui-border/60 bg-black">
      <video v-show="live" ref="videoEl" class="block max-h-80 w-full object-contain" autoplay playsinline muted />
      <div v-if="!live" class="flex min-h-[8rem] items-center justify-center p-4 text-center text-xs text-white/80">
        {{ starting ? "Opening camera…" : cameraError || "Camera is off." }}
      </div>
    </div>
    <img v-else :src="previewUrl" alt="Captured photo" class="max-h-80 w-full rounded-lg border border-ui-border/60 object-contain" />

    <div class="flex flex-wrap gap-2">
      <button v-if="!live && !captured" type="button" class="rounded-lg bg-deep-navy px-4 py-2 text-sm text-white disabled:opacity-50" :disabled="starting" @click="start">
        Open camera
      </button>
      <button v-if="live" type="button" class="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" :disabled="sealing" @click="take">
        {{ sealing ? "Sealing…" : "Take photo" }}
      </button>
      <button v-if="captured" type="button" class="rounded-lg border border-ui-border px-4 py-2 text-sm" @click="retake">Retake</button>
    </div>
    <p class="text-xs text-ui-muted">
      Photos are taken here with your camera and fingerprinted (SHA-256) the moment they are taken. Files from your
      computer or gallery are not accepted.
    </p>
    <p v-if="captured" class="break-all font-mono text-[11px] text-ui-muted">SHA-256 {{ captured.sha256 }}</p>
  </div>
</template>

<script setup lang="ts">
import { sealBlob, type SealedBlob } from "~/composables/useEvidenceCapture";

/** Live camera capture for evidence (Evidence Act s.84(2)): no file picker, sealed at capture. */
const emit = defineEmits<{ (e: "captured", value: SealedBlob | null): void }>();

const videoEl = ref<HTMLVideoElement | null>(null);
const stream = ref<MediaStream | null>(null);
const live = ref(false);
const starting = ref(false);
const sealing = ref(false);
const cameraError = ref("");
const captured = ref<SealedBlob | null>(null);
const previewUrl = ref("");

async function start() {
  cameraError.value = "";
  if (!navigator.mediaDevices?.getUserMedia) {
    cameraError.value = "This browser cannot open the camera. Use the e-mobilize app instead.";
    return;
  }
  starting.value = true;
  try {
    stream.value = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      audio: false,
    });
    live.value = true;
    await nextTick();
    if (videoEl.value) {
      videoEl.value.srcObject = stream.value;
      await videoEl.value.play().catch(() => undefined);
    }
  } catch {
    cameraError.value = "Camera access was refused or no camera was found.";
  } finally {
    starting.value = false;
  }
}

function stop() {
  stream.value?.getTracks().forEach((t) => t.stop());
  stream.value = null;
  live.value = false;
}

async function take() {
  const video = videoEl.value;
  if (!video || !video.videoWidth) {
    cameraError.value = "Camera is not ready yet. Try again in a moment.";
    return;
  }
  sealing.value = true;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    if (!blob) throw new Error("no frame");
    captured.value = await sealBlob(blob, "web_camera");
    previewUrl.value = URL.createObjectURL(blob);
    stop();
    emit("captured", captured.value);
  } catch {
    cameraError.value = "Could not take the photo. Try again.";
  } finally {
    sealing.value = false;
  }
}

function retake() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = "";
  captured.value = null;
  emit("captured", null);
  void start();
}

/** Clear after a successful upload. */
function reset() {
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value);
  previewUrl.value = "";
  captured.value = null;
  stop();
}

defineExpose({ reset });
onBeforeUnmount(reset);
</script>
