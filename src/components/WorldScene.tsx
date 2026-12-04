// Playable 3D Voxel RPG Game World for Hearthbound
// Powered by Three.js with Original Procedural Voxel Engine & Modern RPG HUD
// Features: First & Third Person Camera, WASD/Touch Physics & Collision,
// Voxel Raycasting & Mining, Block Placement, Dynamic Landmark Progression,
// Animated 3D NPCs, Celestial Day/Sunset/Night lighting, and Celebration Fireworks.

import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { VoxelWorld, VOXEL_BUILDINGS } from '../game3d/voxelWorld';
import { PlayerController, CameraMode } from '../game3d/playerController';
import { VoxelEnvironment } from '../game3d/voxelEnvironment';
import { VoxelNpcManager } from '../game3d/voxelNpcs';
import { BlockType, BLOCK_DEFS, HotbarSlot, VoxelBuildingDef, VoxelNpcDef } from '../game3d/voxelTypes';
import { LocationId, PlayerStats, Quest, FloatingReward, AttributeType } from '../types';
import { soundSystem } from '../utils/sound';
import {
  Sun,
  Moon,
  Flame,
  Sparkles,
  BookOpen,
  Dumbbell,
  Palette,
  Users,
  Flower2,
  Home,
  MessageSquare,
  Eye,
  Pickaxe,
  Hammer,
  HelpCircle,
  Compass,
  ArrowUp
} from 'lucide-react';

interface WorldSceneProps {
  stats: PlayerStats;
  quests: Quest[];
  onSelectLocation: (locId: LocationId) => void;
  activeBuildingGlow: LocationId | null;
  floatingRewards: FloatingReward[];
  timeOfDay: 'day' | 'sunset' | 'night';
  setTimeOfDay: (time: 'day' | 'sunset' | 'night') => void;
}

const DEFAULT_HOTBAR: HotbarSlot[] = [
  { type: 'planks', name: 'Planks', count: 64, iconColor: '#b45309' },
  { type: 'cobble', name: 'Cobblestone', count: 64, iconColor: '#64748b' },
  { type: 'wood_oak', name: 'Oak Wood', count: 32, iconColor: '#854d0e' },
  { type: 'brick', name: 'Brick', count: 48, iconColor: '#b91c1c' },
  { type: 'glass', name: 'Glass', count: 32, iconColor: '#bae6fd' },
  { type: 'lantern', name: 'Lantern', count: 16, iconColor: '#fef08a' },
  { type: 'crystal_lapis', name: 'Lapis', count: 12, iconColor: '#38bdf8' },
  { type: 'leaves_blossom', name: 'Blossom', count: 24, iconColor: '#f472b6' }
];

export const WorldScene: React.FC<WorldSceneProps> = ({
  stats,
  quests,
  onSelectLocation,
  activeBuildingGlow,
  floatingRewards,
  timeOfDay,
  setTimeOfDay
}) => {
  const mountRef = useRef<HTMLDivElement>(null);

  // Three.js Engine References
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const worldRef = useRef<VoxelWorld | null>(null);
  const envRef = useRef<VoxelEnvironment | null>(null);
  const playerRef = useRef<PlayerController | null>(null);
  const npcManagerRef = useRef<VoxelNpcManager | null>(null);
  const animationFrameRef = useRef<number>(0);

  // UI States
  const [cameraMode, setCameraMode] = useState<CameraMode>('third_person');
  const [nearbyBuilding, setNearbyBuilding] = useState<VoxelBuildingDef | null>(null);
  const [nearbyNpc, setNearbyNpc] = useState<VoxelNpcDef | null>(null);
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [miningProgress, setMiningProgress] = useState<number>(0);
  const [minedNotice, setMinedNotice] = useState<string | null>(null);
  const [showControlsHelp, setShowControlsHelp] = useState(false);

  // Voxel Hotbar State
  const [hotbar, setHotbar] = useState<HotbarSlot[]>(DEFAULT_HOTBAR);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(0);

  // Mobile / Touch controls
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  const joystickRef = useRef<HTMLDivElement>(null);
  const [joystickPos, setJoystickPos] = useState({ x: 0, y: 0 });
  const [joystickActive, setJoystickActive] = useState(false);
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  const lookTouchLast = useRef<{ x: number; y: number } | null>(null);

  // Check touch device
  useEffect(() => {
    const checkTouch = () => {
      setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth < 768);
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Enter a location safely
  const handleEnterLocation = useCallback((locId: LocationId) => {
    soundSystem.playLocationEnter();
    onSelectLocation(locId);
  }, [onSelectLocation]);

  // Talk to NPC
  const handleTalkNpc = useCallback((npc: VoxelNpcDef) => {
    soundSystem.playClick();
    onSelectLocation(npc.locationId);
  }, [onSelectLocation]);

  // Callback when a block is mined
  const handleBlockMined = useCallback((type: BlockType, name: string, xp: number) => {
    // Add to hotbar inventory count
    setHotbar(prev => {
      const idx = prev.findIndex(s => s.type === type);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = { ...next[idx], count: next[idx].count + 1 };
        return next;
      }
      return prev;
    });

    // Show temporary notice
    setMinedNotice(`+${xp} XP · Mined ${name}`);
    setTimeout(() => {
      setMinedNotice(null);
    }, 1800);
  }, []);

  // Place active hotbar block
  const handlePlaceActiveBlock = useCallback(() => {
    if (!playerRef.current) return;
    const activeSlot = hotbar[selectedSlotIndex];
    if (!activeSlot || activeSlot.count <= 0) return;

    const placed = playerRef.current.placeBlock(activeSlot.type);
    if (placed) {
      setHotbar(prev => {
        const next = [...prev];
        next[selectedSlotIndex] = {
          ...next[selectedSlotIndex],
          count: Math.max(0, next[selectedSlotIndex].count - 1)
        };
        return next;
      });
    }
  }, [hotbar, selectedSlotIndex]);

  // Teleport to landmark
  const handleTeleportTo = (b: VoxelBuildingDef) => {
    if (!playerRef.current) return;
    soundSystem.playClick();
    playerRef.current.position.set(b.entrance.x, b.entrance.y + 1, b.entrance.z);
    playerRef.current.velocity.set(0, 0, 0);
  };

  // =========================================================================
  // 1. INITIALIZE THREE.JS 3D VOXEL WORLD
  // =========================================================================
  useEffect(() => {
    if (!mountRef.current) return;

    const container = mountRef.current;
    const width = container.clientWidth || 960;
    const height = container.clientHeight || 640;

    // 1. Scene
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // 2. Camera
    const camera = new THREE.PerspectiveCamera(70, width / height, 0.1, 300);
    cameraRef.current = camera;

    // 3. Renderer with soft shadows
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // 4. Voxel World with full procedural terrain, landmarks, caverns
    const world = new VoxelWorld(scene);
    world.generateInitialWorld(stats.attributes);
    worldRef.current = world;

    // 5. Dynamic Lighting & Celestial Orbit
    const env = new VoxelEnvironment(scene);
    env.setTimeOfDay(timeOfDay);
    envRef.current = env;

    // 6. 3D Animated NPCs
    const npcManager = new VoxelNpcManager(scene, (npc) => {
      handleTalkNpc(npc);
    });
    npcManagerRef.current = npcManager;

    // 7. Player Controller (First/Third Person, Physics, Mining, Placing)
    const player = new PlayerController(
      camera,
      world,
      renderer.domElement,
      handleBlockMined
    );
    player.position.set(0, 6, 6); // start near homestead road
    playerRef.current = player;

    // 8. Animation & Render Loop
    let lastTime = performance.now();

    const animate = (currentTime: number) => {
      animationFrameRef.current = requestAnimationFrame(animate);

      const delta = Math.min((currentTime - lastTime) * 0.001, 0.1);
      lastTime = currentTime;

      // Update player physics & raycasting
      player.update(delta);

      // Update environment (clouds, particles, fireworks)
      env.update(delta);

      // Update NPCs (animations & proximity)
      const closestNpc = npcManager.update(delta, player.position);
      setNearbyNpc(closestNpc);

      // Check landmark proximity
      const closestBuilding = player.getClosestLandmark(6.5);
      setNearbyBuilding(closestBuilding);

      // Update UI states
      setIsPointerLocked(player.isPointerLocked);
      setMiningProgress(player.miningProgress);

      // Render
      renderer.render(scene, camera);
    };

    animationFrameRef.current = requestAnimationFrame(animate);

    // 9. Window Resize Handling
    const handleResize = () => {
      if (!container || !renderer || !camera) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);

    // Keyboard Shortcuts for Hotbar (1 - 8), Interact (E), Place (F / Right Click)
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['1', '2', '3', '4', '5', '6', '7', '8'].includes(e.key)) {
        const slot = parseInt(e.key, 10) - 1;
        setSelectedSlotIndex(slot);
        soundSystem.playClick();
      }

      if (e.code === 'KeyE') {
        if (nearbyBuilding) {
          handleEnterLocation(nearbyBuilding.id);
        } else if (nearbyNpc) {
          handleTalkNpc(nearbyNpc);
        }
      }

      if (e.code === 'KeyF') {
        handlePlaceActiveBlock();
      }
    };

    // Right-click to place block
    const handleRightClick = (e: MouseEvent) => {
      if (e.button === 2) {
        e.preventDefault();
        handlePlaceActiveBlock();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    renderer.domElement.addEventListener('mousedown', handleRightClick);

    return () => {
      cancelAnimationFrame(animationFrameRef.current);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      renderer.domElement.removeEventListener('mousedown', handleRightClick);

      player.dispose();
      npcManager.dispose();
      env.dispose();
      world.dispose();
      renderer.dispose();

      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Synchronize Player Attributes Progression with 3D Voxel World
  useEffect(() => {
    if (worldRef.current) {
      worldRef.current.updateAllProgressionTiers(stats.attributes);
      worldRef.current.rebuildAllMeshes();
    }
  }, [stats.attributes]);

  // Synchronize Time of Day
  useEffect(() => {
    if (envRef.current) {
      envRef.current.setTimeOfDay(timeOfDay);
    }
  }, [timeOfDay]);

  // Trigger Fireworks on quest completion rewards
  const prevRewardCount = useRef(floatingRewards.length);
  useEffect(() => {
    if (floatingRewards.length > prevRewardCount.current) {
      const targetPos = playerRef.current ? playerRef.current.position : new THREE.Vector3(0, 7, 0);
      envRef.current?.triggerCelebrationAt(targetPos.x, targetPos.y + 2, targetPos.z);
    }
    prevRewardCount.current = floatingRewards.length;
  }, [floatingRewards]);

  // Toggle First / Third Person Camera
  const handleToggleCamera = () => {
    if (!playerRef.current) return;
    playerRef.current.toggleCameraMode();
    setCameraMode(playerRef.current.cameraMode);
  };

  // =========================================================================
  // TOUCH CONTROLS (JOYSTICK & SWIPE LOOK)
  // =========================================================================
  const handleJoystickTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    const touch = e.touches[0];
    const rect = e.currentTarget.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    touchOrigin.current = { x: centerX, y: centerY };
    setJoystickActive(true);
    updateJoystickPosition(touch.clientX, touch.clientY);
  };

  const handleJoystickTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!joystickActive || !touchOrigin.current) return;
    const touch = e.touches[0];
    updateJoystickPosition(touch.clientX, touch.clientY);
  };

  const handleJoystickTouchEnd = () => {
    setJoystickActive(false);
    setJoystickPos({ x: 0, y: 0 });
    touchOrigin.current = null;
    playerRef.current?.setTouchMoveVector(0, 0);
  };

  const updateJoystickPosition = (clientX: number, clientY: number) => {
    if (!touchOrigin.current) return;
    const maxRadius = 38;
    const dx = clientX - touchOrigin.current.x;
    const dy = clientY - touchOrigin.current.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    const clampedDist = Math.min(maxRadius, dist);
    const angle = Math.atan2(dy, dx);

    const posX = Math.cos(angle) * clampedDist;
    const posY = Math.sin(angle) * clampedDist;

    setJoystickPos({ x: posX, y: posY });

    const normX = clampedDist > 5 ? posX / maxRadius : 0;
    const normY = clampedDist > 5 ? posY / maxRadius : 0;
    playerRef.current?.setTouchMoveVector(normX, normY);
  };

  // Look touch area on right screen half for mobile
  const handleLookTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    lookTouchLast.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleLookTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!lookTouchLast.current || !playerRef.current) return;
    const touch = e.touches[0];
    const dx = touch.clientX - lookTouchLast.current.x;
    const dy = touch.clientY - lookTouchLast.current.y;
    playerRef.current.addLookDelta(dx * 0.005, dy * 0.005);
    lookTouchLast.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleLookTouchEnd = () => {
    lookTouchLast.current = null;
  };

  const getAttributeIcon = (attr: AttributeType | 'all') => {
    switch (attr) {
      case 'intellect': return <BookOpen className="w-3.5 h-3.5 text-sky-400" />;
      case 'strength': return <Dumbbell className="w-3.5 h-3.5 text-rose-400" />;
      case 'creativity': return <Palette className="w-3.5 h-3.5 text-amber-400" />;
      case 'social': return <Users className="w-3.5 h-3.5 text-emerald-400" />;
      case 'wellness': return <Flower2 className="w-3.5 h-3.5 text-pink-400" />;
      default: return <Home className="w-3.5 h-3.5 text-amber-300" />;
    }
  };

  return (
    <div className="w-full flex flex-col items-center select-none">
      {/* The 3D Voxel Stage Container */}
      <div 
        className="w-full h-[580px] sm:h-[640px] md:h-[720px] rounded-2xl overflow-hidden relative border border-slate-800/90 shadow-2xl bg-[#070b14]"
      >
        {/* Three.js 3D Canvas Mount */}
        <div ref={mountRef} className="w-full h-full cursor-crosshair" />

        {/* =================================================================== */}
        {/* CENTER CROSSHAIR & MINING PROGRESS RING */}
        {/* =================================================================== */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center">
          {/* Subtle Crosshair Dot / Reticle */}
          <div className="w-2.5 h-2.5 rounded-full border border-white/80 bg-white/40 shadow-sm" />

          {/* Radial Mining Progress Indicator */}
          {miningProgress > 0 && (
            <div className="absolute w-12 h-12 flex items-center justify-center">
              <svg className="w-12 h-12 -rotate-90" viewBox="0 0 36 36">
                <path
                  className="text-slate-800/60"
                  strokeWidth="3.5"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
                <path
                  className="text-amber-400"
                  strokeDasharray={`${Math.round(miningProgress * 100)}, 100`}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  stroke="currentColor"
                  fill="none"
                  d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                />
              </svg>
            </div>
          )}
        </div>

        {/* Floating Mining XP / Item Toast */}
        {minedNotice && (
          <div className="absolute bottom-28 left-1/2 -translate-x-1/2 z-30 pointer-events-none animate-in fade-in slide-in-from-bottom-3 duration-200">
            <div className="px-4 py-1.5 rounded-full bg-amber-500/90 backdrop-blur-md border border-amber-300 text-slate-950 font-bold text-xs shadow-xl flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-950" />
              <span>{minedNotice}</span>
            </div>
          </div>
        )}

        {/* Pointer Lock Help Banner when not locked */}
        {!isPointerLocked && !isTouchDevice && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 pointer-events-none">
            <div className="bg-[#0a1120]/80 backdrop-blur-md border border-slate-700/80 rounded-full px-4 py-1.5 text-xs text-slate-300 shadow-xl flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
              <span>Click screen to activate Mouse Look · Press <kbd className="px-1 py-0.5 rounded bg-slate-800 text-amber-300 font-mono text-[10px]">ESC</kbd> to unlock</span>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* TOP-RIGHT CONTROLS: TIME OF DAY & CAMERA VIEW & LANDMARK TELEPORT */}
        {/* =================================================================== */}
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2 pointer-events-none">
          {/* Header Action Bar */}
          <div className="pointer-events-auto bg-[#0a1120]/90 backdrop-blur-md border border-slate-700/80 rounded-lg p-1 flex items-center gap-1.5 shadow-lg">
            {/* Camera View Switcher */}
            <button
              onClick={handleToggleCamera}
              className="px-2 py-1 rounded bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-semibold flex items-center gap-1 transition-colors"
              title="Toggle Camera View [V]"
            >
              <Eye className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">{cameraMode === 'third_person' ? '3rd Person' : '1st Person'}</span>
            </button>

            {/* Time of Day Switcher */}
            <div className="flex items-center gap-1 border-l border-slate-700/80 pl-1.5">
              <button
                onClick={() => {
                  soundSystem.playClick();
                  setTimeOfDay('day');
                }}
                className={`p-1.5 rounded transition-colors ${
                  timeOfDay === 'day'
                    ? 'bg-amber-500/30 text-amber-300 border border-amber-500/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Daylight"
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  soundSystem.playClick();
                  setTimeOfDay('sunset');
                }}
                className={`p-1.5 rounded transition-colors ${
                  timeOfDay === 'sunset'
                    ? 'bg-orange-500/30 text-orange-300 border border-orange-500/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Sunset"
              >
                <Flame className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  soundSystem.playClick();
                  setTimeOfDay('night');
                }}
                className={`p-1.5 rounded transition-colors ${
                  timeOfDay === 'night'
                    ? 'bg-indigo-500/30 text-indigo-300 border border-indigo-500/50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title="Starlit Night"
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Controls Guide Modal Button */}
            <button
              onClick={() => setShowControlsHelp(!showControlsHelp)}
              className="p-1.5 rounded text-slate-400 hover:text-amber-300 transition-colors"
              title="Controls Help"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Quick Landmark Teleport / Navigation List */}
          <div className="hidden sm:flex flex-col gap-1 pointer-events-auto">
            {VOXEL_BUILDINGS.map(b => {
              const activeCount = quests.filter(q => q.locationId === b.id && !q.isCompleted).length;
              return (
                <button
                  key={b.id}
                  onClick={() => handleTeleportTo(b)}
                  className="px-2.5 py-1 rounded bg-[#0a1120]/80 hover:bg-[#111f36] border border-slate-800 hover:border-slate-700 text-xs font-semibold text-slate-300 hover:text-white transition-all flex items-center justify-between gap-2 shadow-sm text-left group"
                >
                  <span className="flex items-center gap-1.5">
                    {getAttributeIcon(b.attribute)}
                    <span className="truncate max-w-[110px] group-hover:text-amber-200">{b.name}</span>
                  </span>
                  {activeCount > 0 && (
                    <span className="w-4 h-4 rounded-full bg-amber-500/20 border border-amber-500/40 text-[10px] font-bold text-amber-300 flex items-center justify-center">
                      {activeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* =================================================================== */}
        {/* CONTROLS GUIDE OVERLAY MODAL */}
        {/* =================================================================== */}
        {showControlsHelp && (
          <div className="absolute top-14 right-3 z-30 w-72 bg-[#0a1120]/95 backdrop-blur-md border border-slate-700 rounded-xl p-4 shadow-2xl animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center justify-between mb-3 border-b border-slate-700/60 pb-2">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider flex items-center gap-1.5">
                <Compass className="w-3.5 h-3.5" />
                Voxel World Controls
              </h4>
              <button
                onClick={() => setShowControlsHelp(false)}
                className="text-slate-400 hover:text-white text-xs font-bold"
              >
                ✕
              </button>
            </div>
            <div className="space-y-2 text-[11px] text-slate-300">
              <div className="flex justify-between">
                <span className="text-slate-400">Move:</span>
                <span className="font-mono text-amber-300 font-bold">W A S D / Arrows</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Jump:</span>
                <span className="font-mono text-amber-300 font-bold">Spacebar</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Sprint:</span>
                <span className="font-mono text-amber-300 font-bold">Left Shift</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Aim / Look:</span>
                <span className="font-mono text-amber-300 font-bold">Mouse (Click to lock)</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Mine Block:</span>
                <span className="font-mono text-amber-300 font-bold">Hold Left Click</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Place Block:</span>
                <span className="font-mono text-amber-300 font-bold">Right Click or [F]</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Select Block:</span>
                <span className="font-mono text-amber-300 font-bold">Keys 1 - 8 / Hotbar</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Toggle Camera:</span>
                <span className="font-mono text-amber-300 font-bold">[V]</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Talk / Enter:</span>
                <span className="font-mono text-amber-300 font-bold">[E]</span>
              </div>
            </div>
          </div>
        )}

        {/* =================================================================== */}
        {/* BOTTOM-CENTER: VOXEL BLOCK HOTBAR */}
        {/* =================================================================== */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          <div className="bg-[#0a1120]/90 backdrop-blur-md border border-slate-700/80 rounded-xl p-1.5 flex items-center gap-1.5 shadow-2xl">
            {hotbar.map((slot, index) => {
              const isSelected = selectedSlotIndex === index;
              return (
                <button
                  key={slot.type}
                  onClick={() => {
                    setSelectedSlotIndex(index);
                    soundSystem.playClick();
                  }}
                  className={`w-11 h-11 rounded-lg flex flex-col items-center justify-between p-1 transition-all relative group cursor-pointer ${
                    isSelected
                      ? 'bg-amber-500/25 border-2 border-amber-400 shadow-lg scale-105'
                      : 'bg-slate-800/80 border border-slate-700/60 hover:border-slate-500'
                  }`}
                  title={`${slot.name} (${slot.count}) - Press ${index + 1}`}
                >
                  <span className="text-[9px] font-mono text-slate-400 absolute top-0.5 left-1">
                    {index + 1}
                  </span>
                  {/* Block Mini Voxel Graphic */}
                  <div
                    style={{ backgroundColor: slot.iconColor }}
                    className="w-4 h-4 rounded-sm border border-black/30 shadow-sm mt-1"
                  />
                  <span className="text-[9px] font-mono font-bold text-slate-200 leading-none">
                    {slot.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* =================================================================== */}
        {/* PROXIMITY INTERACTION BANNER (BUILDING OR NPC) */}
        {/* =================================================================== */}
        {(nearbyBuilding || nearbyNpc) && (
          <div className="absolute bottom-18 sm:bottom-18 left-1/2 -translate-x-1/2 z-30 animate-in fade-in zoom-in-95 duration-150 pointer-events-auto">
            {nearbyBuilding && (
              <div className="bg-[#0a1120]/95 backdrop-blur-md border-2 border-amber-400/80 rounded-xl px-5 py-3 shadow-2xl flex items-center gap-4 text-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-amber-400/15 border border-amber-400/40 flex items-center justify-center text-amber-400 shadow-sm">
                    {getAttributeIcon(nearbyBuilding.attribute)}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-pixel font-bold text-sm tracking-wide text-white uppercase">
                        {nearbyBuilding.name}
                      </h3>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        {nearbyBuilding.attributeName.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-amber-300 font-mono font-bold text-[10px]">E</kbd> or click to open quests
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => handleEnterLocation(nearbyBuilding.id)}
                  className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>Enter</span>
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {!nearbyBuilding && nearbyNpc && (
              <div className="bg-[#0a1120]/95 backdrop-blur-md border-2 border-sky-400/80 rounded-xl px-5 py-3 shadow-2xl flex items-center gap-4 text-slate-100">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-sky-400/15 border border-sky-400/40 flex items-center justify-center text-sky-400 shadow-sm">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-pixel font-bold text-sm tracking-wide text-white">
                        {nearbyNpc.name}
                      </h3>
                      <span className="text-[10px] font-mono text-sky-300 px-1.5 py-0.2 rounded bg-sky-950/60 border border-sky-800">
                        {nearbyNpc.role}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 italic max-w-xs truncate">
                      "{nearbyNpc.dialogue}"
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => handleTalkNpc(nearbyNpc)}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs uppercase tracking-wider transition-all shadow-md active:scale-95 flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <span>View Quests</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* =================================================================== */}
        {/* MOBILE TOUCH CONTROLS (JOYSTICK, LOOK PAD, ACTION BUTTONS) */}
        {/* =================================================================== */}
        {isTouchDevice && (
          <div className="absolute inset-0 pointer-events-none z-30">
            {/* Touch Look Swipe Area (Right half of screen) */}
            <div
              onTouchStart={handleLookTouchStart}
              onTouchMove={handleLookTouchMove}
              onTouchEnd={handleLookTouchEnd}
              onTouchCancel={handleLookTouchEnd}
              className="absolute top-0 right-0 w-1/2 h-3/4 pointer-events-auto"
            />

            {/* Virtual Joystick (Bottom-Left) */}
            <div
              ref={joystickRef}
              onTouchStart={handleJoystickTouchStart}
              onTouchMove={handleJoystickTouchMove}
              onTouchEnd={handleJoystickTouchEnd}
              onTouchCancel={handleJoystickTouchEnd}
              className="absolute bottom-6 left-6 w-28 h-28 rounded-full bg-slate-900/60 backdrop-blur-md border-2 border-slate-700/80 pointer-events-auto flex items-center justify-center touch-none shadow-xl active:border-amber-400/80"
            >
              <div
                style={{
                  transform: `translate(${joystickPos.x}px, ${joystickPos.y}px)`
                }}
                className={`w-12 h-12 rounded-full shadow-lg transition-transform duration-75 flex items-center justify-center ${
                  joystickActive
                    ? 'bg-amber-400 border-2 border-white shadow-amber-500/50'
                    : 'bg-slate-700/80 border border-slate-500'
                }`}
              >
                <Compass className={`w-5 h-5 ${joystickActive ? 'text-slate-950' : 'text-slate-300'}`} />
              </div>
            </div>

            {/* Mobile Action Buttons (Right side): Jump, Mine, Place */}
            <div className="absolute bottom-6 right-6 flex flex-col items-end gap-3 pointer-events-auto">
              {/* Jump Button */}
              <button
                onTouchStart={(e) => {
                  e.preventDefault();
                  playerRef.current?.jump();
                }}
                className="w-12 h-12 rounded-full bg-slate-800/90 border border-slate-600 text-white flex items-center justify-center shadow-lg active:bg-amber-500 active:text-slate-950"
              >
                <ArrowUp className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2">
                {/* Mine Button */}
                <button
                  onTouchStart={(e) => {
                    e.preventDefault();
                    if (playerRef.current) playerRef.current.isMining = true;
                  }}
                  onTouchEnd={(e) => {
                    e.preventDefault();
                    if (playerRef.current) {
                      playerRef.current.isMining = false;
                      playerRef.current.miningProgress = 0;
                    }
                  }}
                  className="w-13 h-13 rounded-full bg-rose-600/90 border border-rose-400 text-white flex flex-col items-center justify-center shadow-lg active:scale-95"
                >
                  <Pickaxe className="w-5 h-5" />
                  <span className="text-[9px] font-bold">MINE</span>
                </button>

                {/* Place Button */}
                <button
                  onTouchStart={(e) => {
                    e.preventDefault();
                    handlePlaceActiveBlock();
                  }}
                  className="w-13 h-13 rounded-full bg-emerald-600/90 border border-emerald-400 text-white flex flex-col items-center justify-center shadow-lg active:scale-95"
                >
                  <Hammer className="w-5 h-5" />
                  <span className="text-[9px] font-bold">PLACE</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
