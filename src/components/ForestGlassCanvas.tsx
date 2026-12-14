import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface ForestGlassCanvasProps {
  backgroundImageUrl: string;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export function ForestGlassCanvas({ backgroundImageUrl }: ForestGlassCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x082f12, 0.022);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.set(0, 0.2, 14);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    // Mandatory studio environment map for metallic & glass highlights
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    // Warm key light + cool forest hemisphere fill + golden rim light
    const hemiLight = new THREE.HemisphereLight(0xd9ead3, 0x082f12, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.8);
    keyLight.position.set(6, 9, 8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9e8356, 1.2);
    rimLight.position.set(-7, -3, 6);
    scene.add(rimLight);

    // 1. Background corporate campus plane with gentle 3D parallax
    const bgGeo = new THREE.PlaneGeometry(32, 20);
    const bgMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.position.set(0, 0, -10);
    scene.add(bgMesh);

    const textureLoader = new THREE.TextureLoader();
    let loadedBgTexture: THREE.Texture | null = null;
    textureLoader.load(
      backgroundImageUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
        loadedBgTexture = tex;
        bgMat.map = tex;
        bgMat.needsUpdate = true;
        updateBackdropCover();
        if (prefersReducedMotion) {
          renderer.render(scene, camera);
        }
      },
      undefined,
      () => {
        // Keep transparent fallback if texture fails
        bgMat.opacity = 0;
      }
    );

    const updateBackdropCover = () => {
      const cw = container.clientWidth || window.innerWidth;
      const ch = container.clientHeight || window.innerHeight;
      const viewAspect = cw / ch;
      const dist = camera.position.z - bgMesh.position.z;
      const vFov = THREE.MathUtils.degToRad(camera.fov);
      const planeH = 2 * Math.tan(vFov / 2) * dist * 1.12;
      const planeW = planeH * viewAspect;

      if (loadedBgTexture?.image) {
        const img = loadedBgTexture.image as { width: number; height: number };
        const imgAspect = img.width / Math.max(1, img.height);
        if (viewAspect > imgAspect) {
          bgMesh.scale.set(planeW / 32, (planeW / imgAspect) / 20, 1);
        } else {
          bgMesh.scale.set((planeH * imgAspect) / 32, planeH / 20, 1);
        }
      } else {
        bgMesh.scale.set(planeW / 32, planeH / 20, 1);
      }
    };

    // 2. Architectural Forest-Gold Kinetic Rings (subtle corporate depth framing)
    const ringGroup = new THREE.Group();
    ringGroup.position.set(0, 0, -2.5);
    scene.add(ringGroup);

    const outerRingGeo = new THREE.TorusGeometry(6.8, 0.018, 12, 128);
    const outerRingMat = new THREE.MeshStandardMaterial({
      color: 0x9e8356,
      metalness: 0.9,
      roughness: 0.2,
      transparent: true,
      opacity: 0.45,
    });
    const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
    outerRing.rotation.set(0.35, -0.25, 0.1);
    ringGroup.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(5.2, 0.014, 12, 112);
    const innerRingMat = new THREE.MeshStandardMaterial({
      color: 0xedf2ec,
      metalness: 0.65,
      roughness: 0.25,
      transparent: true,
      opacity: 0.3,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.set(-0.4, 0.35, 0.2);
    ringGroup.add(innerRing);

    // 3. Instanced Floating Glassmorphic Octahedral Prisms (Gold & Forest Emerald)
    const PRISM_COUNT = 36;
    const prismGeo = new THREE.OctahedronGeometry(0.18, 0);
    const prismMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0.35,
      roughness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.72,
    });
    const prismMesh = new THREE.InstancedMesh(prismGeo, prismMat, PRISM_COUNT);
    prismMesh.frustumCulled = false;
    scene.add(prismMesh);

    const prismData = Array.from({ length: PRISM_COUNT }, (_, i) => {
      const isGold = i % 3 === 0;
      _color.setHex(isGold ? 0x9e8356 : i % 2 === 0 ? 0x1a6b30 : 0xd4e2d1);
      prismMesh.setColorAt(i, _color);
      return {
        x: (Math.random() - 0.5) * 22,
        y: (Math.random() - 0.5) * 13,
        z: -5 + Math.random() * 8,
        speedY: 0.18 + Math.random() * 0.28,
        rotSpeedX: (Math.random() - 0.5) * 0.45,
        rotSpeedY: (Math.random() - 0.5) * 0.55,
        scale: 0.45 + Math.random() * 1.05,
        phase: Math.random() * Math.PI * 2,
      };
    });
    if (prismMesh.instanceColor) prismMesh.instanceColor.needsUpdate = true;

    // 4. Instanced Golden Atmospheric Light Motes
    const MOTE_COUNT = 90;
    const moteGeo = new THREE.SphereGeometry(0.032, 8, 8);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xf4dfb3,
      transparent: true,
      opacity: 0.55,
    });
    const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
    moteMesh.frustumCulled = false;
    scene.add(moteMesh);

    const moteData = Array.from({ length: MOTE_COUNT }, () => ({
      x: (Math.random() - 0.5) * 24,
      y: (Math.random() - 0.5) * 14,
      z: -6 + Math.random() * 10,
      speedY: 0.12 + Math.random() * 0.25,
      drift: 0.2 + Math.random() * 0.4,
      phase: Math.random() * Math.PI * 2,
      scale: 0.5 + Math.random() * 1.2,
    }));

    // Pre-warm shaders on GPU devices
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Pointer parallax state (exponentially damped in render loop)
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      const ny = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
      pointerTargetX = nx * 0.65;
      pointerTargetY = ny * 0.4;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    const handleResize = () => {
      const cw = container.clientWidth || window.innerWidth;
      const ch = container.clientHeight || window.innerHeight;
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      updateBackdropCover();
      if (prefersReducedMotion) {
        renderer.render(scene, camera);
      }
    };
    window.addEventListener('resize', handleResize);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const updateScene = (delta: number, elapsed: number) => {
      // Smooth exponential damping for camera parallax + gentle architectural drift
      const autoX = Math.sin(elapsed * 0.18) * 0.25;
      const autoY = Math.cos(elapsed * 0.14) * 0.15 + 0.15;
      camera.position.x = THREE.MathUtils.damp(
        camera.position.x,
        pointerTargetX + autoX,
        2.8,
        delta
      );
      camera.position.y = THREE.MathUtils.damp(
        camera.position.y,
        pointerTargetY + autoY,
        2.8,
        delta
      );
      camera.lookAt(0, 0, -4);

      // Gentle background scale breath
      outerRing.rotation.z += delta * 0.045;
      outerRing.rotation.y += delta * 0.025;
      innerRing.rotation.z -= delta * 0.06;
      innerRing.rotation.x += delta * 0.02;

      for (let i = 0; i < PRISM_COUNT; i++) {
        const p = prismData[i];
        p.y += p.speedY * delta;
        if (p.y > 7.5) p.y = -7.5;

        const swayX = Math.sin(elapsed * 0.55 + p.phase) * 0.35;
        _dummy.position.set(p.x + swayX, p.y, p.z);
        _dummy.rotation.set(
          elapsed * p.rotSpeedX + p.phase,
          elapsed * p.rotSpeedY + p.phase,
          p.phase * 0.5
        );
        _dummy.scale.setScalar(p.scale);
        _dummy.updateMatrix();
        prismMesh.setMatrixAt(i, _dummy.matrix);
      }
      prismMesh.instanceMatrix.needsUpdate = true;

      for (let i = 0; i < MOTE_COUNT; i++) {
        const m = moteData[i];
        m.y += m.speedY * delta;
        if (m.y > 7.5) m.y = -7.5;

        const pulseScale = m.scale * (0.75 + 0.25 * Math.sin(elapsed * 1.6 + m.phase));
        _dummy.position.set(
          m.x + Math.sin(elapsed * 0.4 + m.phase) * m.drift,
          m.y,
          m.z
        );
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(pulseScale);
        _dummy.updateMatrix();
        moteMesh.setMatrixAt(i, _dummy.matrix);
      }
      moteMesh.instanceMatrix.needsUpdate = true;
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();
      updateScene(delta, elapsed);
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    updateBackdropCover();
    updateScene(0.016, 0);
    renderer.render(scene, camera);

    if (!prefersReducedMotion) {
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('resize', handleResize);

      bgGeo.dispose();
      bgMat.dispose();
      loadedBgTexture?.dispose();
      outerRingGeo.dispose();
      outerRingMat.dispose();
      innerRingGeo.dispose();
      innerRingMat.dispose();
      prismGeo.dispose();
      prismMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [backgroundImageUrl]);

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      className="absolute inset-0 h-full w-full pointer-events-none"
    />
  );
}
