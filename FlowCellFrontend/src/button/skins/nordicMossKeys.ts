// Generated from Nordic Moss Key Studio renders (Nordic Moss se4rwei, Quixel Megascans); do not edit by hand.
// The Main key geometry, picture bounds and 12-frame travel; numbered keys (k100-2 ...) are their base key
// with the moss cut from another place, so keys of one width can each draw their own picture.
// Each key's frame strip is its own picture file, loaded only when a window draws that key.
import type { RenderedKeySet } from "./renderedKeys";
import { registerBundledKeySprite } from "./trustedKeySprites";

import nordicMossSprite0 from "../../assets/main-key-sprites/nordic-moss/k048.webp";
import nordicMossSprite1 from "../../assets/main-key-sprites/nordic-moss/k048-2.webp";
import nordicMossSprite2 from "../../assets/main-key-sprites/nordic-moss/k048-3.webp";
import nordicMossSprite3 from "../../assets/main-key-sprites/nordic-moss/k052.webp";
import nordicMossSprite4 from "../../assets/main-key-sprites/nordic-moss/k052-2.webp";
import nordicMossSprite5 from "../../assets/main-key-sprites/nordic-moss/k052-3.webp";
import nordicMossSprite6 from "../../assets/main-key-sprites/nordic-moss/k056.webp";
import nordicMossSprite7 from "../../assets/main-key-sprites/nordic-moss/k056-2.webp";
import nordicMossSprite8 from "../../assets/main-key-sprites/nordic-moss/k056-3.webp";
import nordicMossSprite9 from "../../assets/main-key-sprites/nordic-moss/k056-4.webp";
import nordicMossSprite10 from "../../assets/main-key-sprites/nordic-moss/k056-5.webp";
import nordicMossSprite11 from "../../assets/main-key-sprites/nordic-moss/k056-6.webp";
import nordicMossSprite12 from "../../assets/main-key-sprites/nordic-moss/k060.webp";
import nordicMossSprite13 from "../../assets/main-key-sprites/nordic-moss/k060-2.webp";
import nordicMossSprite14 from "../../assets/main-key-sprites/nordic-moss/k060-3.webp";
import nordicMossSprite15 from "../../assets/main-key-sprites/nordic-moss/k060-4.webp";
import nordicMossSprite16 from "../../assets/main-key-sprites/nordic-moss/k064.webp";
import nordicMossSprite17 from "../../assets/main-key-sprites/nordic-moss/k064-2.webp";
import nordicMossSprite18 from "../../assets/main-key-sprites/nordic-moss/k064-3.webp";
import nordicMossSprite19 from "../../assets/main-key-sprites/nordic-moss/k064-4.webp";
import nordicMossSprite20 from "../../assets/main-key-sprites/nordic-moss/k064-5.webp";
import nordicMossSprite21 from "../../assets/main-key-sprites/nordic-moss/k068.webp";
import nordicMossSprite22 from "../../assets/main-key-sprites/nordic-moss/k068b.webp";
import nordicMossSprite23 from "../../assets/main-key-sprites/nordic-moss/k068c.webp";
import nordicMossSprite24 from "../../assets/main-key-sprites/nordic-moss/k068d.webp";
import nordicMossSprite25 from "../../assets/main-key-sprites/nordic-moss/k072.webp";
import nordicMossSprite26 from "../../assets/main-key-sprites/nordic-moss/k072b.webp";
import nordicMossSprite27 from "../../assets/main-key-sprites/nordic-moss/k072c.webp";
import nordicMossSprite28 from "../../assets/main-key-sprites/nordic-moss/k072-4.webp";
import nordicMossSprite29 from "../../assets/main-key-sprites/nordic-moss/k072-5.webp";
import nordicMossSprite30 from "../../assets/main-key-sprites/nordic-moss/k076.webp";
import nordicMossSprite31 from "../../assets/main-key-sprites/nordic-moss/k076-2.webp";
import nordicMossSprite32 from "../../assets/main-key-sprites/nordic-moss/k076-3.webp";
import nordicMossSprite33 from "../../assets/main-key-sprites/nordic-moss/k076-4.webp";
import nordicMossSprite34 from "../../assets/main-key-sprites/nordic-moss/k076-5.webp";
import nordicMossSprite35 from "../../assets/main-key-sprites/nordic-moss/k076-6.webp";
import nordicMossSprite36 from "../../assets/main-key-sprites/nordic-moss/k080.webp";
import nordicMossSprite37 from "../../assets/main-key-sprites/nordic-moss/k080-2.webp";
import nordicMossSprite38 from "../../assets/main-key-sprites/nordic-moss/k080-3.webp";
import nordicMossSprite39 from "../../assets/main-key-sprites/nordic-moss/k080-4.webp";
import nordicMossSprite40 from "../../assets/main-key-sprites/nordic-moss/k080-5.webp";
import nordicMossSprite41 from "../../assets/main-key-sprites/nordic-moss/k084.webp";
import nordicMossSprite42 from "../../assets/main-key-sprites/nordic-moss/k084-2.webp";
import nordicMossSprite43 from "../../assets/main-key-sprites/nordic-moss/k084-3.webp";
import nordicMossSprite44 from "../../assets/main-key-sprites/nordic-moss/k084-4.webp";
import nordicMossSprite45 from "../../assets/main-key-sprites/nordic-moss/k084-5.webp";
import nordicMossSprite46 from "../../assets/main-key-sprites/nordic-moss/k088.webp";
import nordicMossSprite47 from "../../assets/main-key-sprites/nordic-moss/k088b.webp";
import nordicMossSprite48 from "../../assets/main-key-sprites/nordic-moss/k088c.webp";
import nordicMossSprite49 from "../../assets/main-key-sprites/nordic-moss/k088-4.webp";
import nordicMossSprite50 from "../../assets/main-key-sprites/nordic-moss/k092.webp";
import nordicMossSprite51 from "../../assets/main-key-sprites/nordic-moss/k092-2.webp";
import nordicMossSprite52 from "../../assets/main-key-sprites/nordic-moss/k092-3.webp";
import nordicMossSprite53 from "../../assets/main-key-sprites/nordic-moss/k092-4.webp";
import nordicMossSprite54 from "../../assets/main-key-sprites/nordic-moss/k096.webp";
import nordicMossSprite55 from "../../assets/main-key-sprites/nordic-moss/k096b.webp";
import nordicMossSprite56 from "../../assets/main-key-sprites/nordic-moss/k096c.webp";
import nordicMossSprite57 from "../../assets/main-key-sprites/nordic-moss/k096-4.webp";
import nordicMossSprite58 from "../../assets/main-key-sprites/nordic-moss/k096-5.webp";
import nordicMossSprite59 from "../../assets/main-key-sprites/nordic-moss/k100.webp";
import nordicMossSprite60 from "../../assets/main-key-sprites/nordic-moss/k100b.webp";
import nordicMossSprite61 from "../../assets/main-key-sprites/nordic-moss/k100c.webp";
import nordicMossSprite62 from "../../assets/main-key-sprites/nordic-moss/k100d.webp";
import nordicMossSprite63 from "../../assets/main-key-sprites/nordic-moss/k100-5.webp";
import nordicMossSprite64 from "../../assets/main-key-sprites/nordic-moss/k100-6.webp";
import nordicMossSprite65 from "../../assets/main-key-sprites/nordic-moss/k100-7.webp";
import nordicMossSprite66 from "../../assets/main-key-sprites/nordic-moss/k100-8.webp";
import nordicMossSprite67 from "../../assets/main-key-sprites/nordic-moss/k100-9.webp";
import nordicMossSprite68 from "../../assets/main-key-sprites/nordic-moss/k100-10.webp";
import nordicMossSprite69 from "../../assets/main-key-sprites/nordic-moss/k100-11.webp";
import nordicMossSprite70 from "../../assets/main-key-sprites/nordic-moss/k100-12.webp";
import nordicMossSprite71 from "../../assets/main-key-sprites/nordic-moss/k100-13.webp";
import nordicMossSprite72 from "../../assets/main-key-sprites/nordic-moss/k100-14.webp";
import nordicMossSprite73 from "../../assets/main-key-sprites/nordic-moss/k100-15.webp";
import nordicMossSprite74 from "../../assets/main-key-sprites/nordic-moss/k100-16.webp";
import nordicMossSprite75 from "../../assets/main-key-sprites/nordic-moss/k100-17.webp";
import nordicMossSprite76 from "../../assets/main-key-sprites/nordic-moss/k100-18.webp";
import nordicMossSprite77 from "../../assets/main-key-sprites/nordic-moss/k100-19.webp";
import nordicMossSprite78 from "../../assets/main-key-sprites/nordic-moss/k100-20.webp";
import nordicMossSprite79 from "../../assets/main-key-sprites/nordic-moss/k104.webp";
import nordicMossSprite80 from "../../assets/main-key-sprites/nordic-moss/k104b.webp";
import nordicMossSprite81 from "../../assets/main-key-sprites/nordic-moss/k104c.webp";
import nordicMossSprite82 from "../../assets/main-key-sprites/nordic-moss/k104-4.webp";
import nordicMossSprite83 from "../../assets/main-key-sprites/nordic-moss/k104-5.webp";
import nordicMossSprite84 from "../../assets/main-key-sprites/nordic-moss/k108.webp";
import nordicMossSprite85 from "../../assets/main-key-sprites/nordic-moss/k108b.webp";
import nordicMossSprite86 from "../../assets/main-key-sprites/nordic-moss/k108c.webp";
import nordicMossSprite87 from "../../assets/main-key-sprites/nordic-moss/k108d.webp";
import nordicMossSprite88 from "../../assets/main-key-sprites/nordic-moss/k112.webp";
import nordicMossSprite89 from "../../assets/main-key-sprites/nordic-moss/k112-2.webp";
import nordicMossSprite90 from "../../assets/main-key-sprites/nordic-moss/k112-3.webp";
import nordicMossSprite91 from "../../assets/main-key-sprites/nordic-moss/k112-4.webp";
import nordicMossSprite92 from "../../assets/main-key-sprites/nordic-moss/k116.webp";
import nordicMossSprite93 from "../../assets/main-key-sprites/nordic-moss/k116-2.webp";
import nordicMossSprite94 from "../../assets/main-key-sprites/nordic-moss/k116-3.webp";
import nordicMossSprite95 from "../../assets/main-key-sprites/nordic-moss/k120.webp";
import nordicMossSprite96 from "../../assets/main-key-sprites/nordic-moss/k120-2.webp";
import nordicMossSprite97 from "../../assets/main-key-sprites/nordic-moss/k120-3.webp";
import nordicMossSprite98 from "../../assets/main-key-sprites/nordic-moss/k124.webp";
import nordicMossSprite99 from "../../assets/main-key-sprites/nordic-moss/k124-2.webp";
import nordicMossSprite100 from "../../assets/main-key-sprites/nordic-moss/k124-3.webp";
import nordicMossSprite101 from "../../assets/main-key-sprites/nordic-moss/k124-4.webp";
import nordicMossSprite102 from "../../assets/main-key-sprites/nordic-moss/k128.webp";
import nordicMossSprite103 from "../../assets/main-key-sprites/nordic-moss/k128-2.webp";
import nordicMossSprite104 from "../../assets/main-key-sprites/nordic-moss/k128-3.webp";
import nordicMossSprite105 from "../../assets/main-key-sprites/nordic-moss/k128-4.webp";
import nordicMossSprite106 from "../../assets/main-key-sprites/nordic-moss/k132.webp";
import nordicMossSprite107 from "../../assets/main-key-sprites/nordic-moss/k132-2.webp";
import nordicMossSprite108 from "../../assets/main-key-sprites/nordic-moss/k132-3.webp";
import nordicMossSprite109 from "../../assets/main-key-sprites/nordic-moss/k136.webp";
import nordicMossSprite110 from "../../assets/main-key-sprites/nordic-moss/k136-2.webp";
import nordicMossSprite111 from "../../assets/main-key-sprites/nordic-moss/k136-3.webp";
import nordicMossSprite112 from "../../assets/main-key-sprites/nordic-moss/k140.webp";
import nordicMossSprite113 from "../../assets/main-key-sprites/nordic-moss/k140-2.webp";
import nordicMossSprite114 from "../../assets/main-key-sprites/nordic-moss/k140-3.webp";
import nordicMossSprite115 from "../../assets/main-key-sprites/nordic-moss/k144.webp";
import nordicMossSprite116 from "../../assets/main-key-sprites/nordic-moss/k144-2.webp";
import nordicMossSprite117 from "../../assets/main-key-sprites/nordic-moss/k144-3.webp";
import nordicMossSprite118 from "../../assets/main-key-sprites/nordic-moss/k148.webp";
import nordicMossSprite119 from "../../assets/main-key-sprites/nordic-moss/k148-2.webp";
import nordicMossSprite120 from "../../assets/main-key-sprites/nordic-moss/k148-3.webp";
import nordicMossSprite121 from "../../assets/main-key-sprites/nordic-moss/k152.webp";
import nordicMossSprite122 from "../../assets/main-key-sprites/nordic-moss/k152-2.webp";
import nordicMossSprite123 from "../../assets/main-key-sprites/nordic-moss/k152-3.webp";
import nordicMossSprite124 from "../../assets/main-key-sprites/nordic-moss/k156.webp";
import nordicMossSprite125 from "../../assets/main-key-sprites/nordic-moss/k156-2.webp";
import nordicMossSprite126 from "../../assets/main-key-sprites/nordic-moss/k156-3.webp";
import nordicMossSprite127 from "../../assets/main-key-sprites/nordic-moss/k160.webp";
import nordicMossSprite128 from "../../assets/main-key-sprites/nordic-moss/k160-2.webp";
import nordicMossSprite129 from "../../assets/main-key-sprites/nordic-moss/k160-3.webp";
import nordicMossSprite130 from "../../assets/main-key-sprites/nordic-moss/k164.webp";
import nordicMossSprite131 from "../../assets/main-key-sprites/nordic-moss/k164-2.webp";
import nordicMossSprite132 from "../../assets/main-key-sprites/nordic-moss/k164-3.webp";

export const NORDIC_MOSS_KEYS: RenderedKeySet = {
  "k048": { sprite: "", spriteUrl: nordicMossSprite0, picture: [-12.514,-12.863,91.029,82.618], frames: 12, profile: "6 9 0,0 1.652352,0.091 6.608599,0.365 14.869549,0.82 26.435204,1.457 41.304753,2.272 50,2.748 59.479006,3.265 80.957964,4.433 90.478982,4.948 95.239491,5.206 100,5.463" },
  "k048-2": { sprite: "", spriteUrl: nordicMossSprite1, picture: [-12.514,-12.863,91.029,82.618], frames: 12, profile: "6 9 0,0 1.652352,0.091 6.608599,0.365 14.869549,0.82 26.435204,1.457 41.304753,2.272 50,2.748 59.479006,3.265 80.957964,4.433 90.478982,4.948 95.239491,5.206 100,5.463" },
  "k048-3": { sprite: "", spriteUrl: nordicMossSprite2, picture: [-12.514,-12.863,91.029,82.618], frames: 12, profile: "6 9 0,0 1.652352,0.091 6.608599,0.365 14.869549,0.82 26.435204,1.457 41.304753,2.272 50,2.748 59.479006,3.265 80.957964,4.433 90.478982,4.948 95.239491,5.206 100,5.463" },
  "k052": { sprite: "", spriteUrl: nordicMossSprite3, picture: [-12.452,-12.852,94.905,82.547], frames: 12, profile: "6 9 0,0 1.678779,0.1 6.714294,0.398 15.107367,0.895 26.857999,1.589 41.965366,2.478 50,2.949 60.430291,3.56 82.252775,4.832 91.126387,5.347 95.563194,5.605 100,5.862" },
  "k052-2": { sprite: "", spriteUrl: nordicMossSprite4, picture: [-12.452,-12.852,94.905,82.547], frames: 12, profile: "6 9 0,0 1.678779,0.1 6.714294,0.398 15.107367,0.895 26.857999,1.589 41.965366,2.478 50,2.949 60.430291,3.56 82.252775,4.832 91.126387,5.347 95.563194,5.605 100,5.862" },
  "k052-3": { sprite: "", spriteUrl: nordicMossSprite5, picture: [-12.452,-12.852,94.905,82.547], frames: 12, profile: "6 9 0,0 1.678779,0.1 6.714294,0.398 15.107367,0.895 26.857999,1.589 41.965366,2.478 50,2.949 60.430291,3.56 82.252775,4.832 91.126387,5.347 95.563194,5.605 100,5.862" },
  "k056": { sprite: "", spriteUrl: nordicMossSprite6, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k056-2": { sprite: "", spriteUrl: nordicMossSprite7, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k056-3": { sprite: "", spriteUrl: nordicMossSprite8, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k056-4": { sprite: "", spriteUrl: nordicMossSprite9, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k056-5": { sprite: "", spriteUrl: nordicMossSprite10, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k056-6": { sprite: "", spriteUrl: nordicMossSprite11, picture: [-12.398,-12.843,98.796,82.494], frames: 12, profile: "6 9 0,0 1.696219,0.106 6.784044,0.423 15.264307,0.951 27.137008,1.687 42.401315,2.631 50,3.099 61.058061,3.779 83.107243,5.129 91.553622,5.644 95.776811,5.901 100,6.158" },
  "k060": { sprite: "", spriteUrl: nordicMossSprite12, picture: [-12.421,-12.855,102.842,82.57], frames: 12, profile: "6 9 0,0 1.670666,0.097 6.681845,0.387 15.034356,0.871 26.728199,1.546 41.762556,2.412 50,2.884 60.138244,3.465 81.855264,4.703 90.927632,5.219 95.463816,5.476 100,5.733" },
  "k060-2": { sprite: "", spriteUrl: nordicMossSprite13, picture: [-12.421,-12.855,102.842,82.57], frames: 12, profile: "6 9 0,0 1.670666,0.097 6.681845,0.387 15.034356,0.871 26.728199,1.546 41.762556,2.412 50,2.884 60.138244,3.465 81.855264,4.703 90.927632,5.219 95.463816,5.476 100,5.733" },
  "k060-3": { sprite: "", spriteUrl: nordicMossSprite14, picture: [-12.421,-12.855,102.842,82.57], frames: 12, profile: "6 9 0,0 1.670666,0.097 6.681845,0.387 15.034356,0.871 26.728199,1.546 41.762556,2.412 50,2.884 60.138244,3.465 81.855264,4.703 90.927632,5.219 95.463816,5.476 100,5.733" },
  "k060-4": { sprite: "", spriteUrl: nordicMossSprite15, picture: [-12.421,-12.855,102.842,82.57], frames: 12, profile: "6 9 0,0 1.670666,0.097 6.681845,0.387 15.034356,0.871 26.728199,1.546 41.762556,2.412 50,2.884 60.138244,3.465 81.855264,4.703 90.927632,5.219 95.463816,5.476 100,5.733" },
  "k064": { sprite: "", spriteUrl: nordicMossSprite16, picture: [-12.343,-12.842,106.687,82.485], frames: 12, profile: "6 9 0,0 1.699257,0.107 6.796194,0.428 15.291646,0.961 27.18561,1.705 42.477256,2.659 50,3.127 61.167415,3.82 83.256087,5.184 91.628044,5.699 95.814022,5.956 100,6.213" },
  "k064-2": { sprite: "", spriteUrl: nordicMossSprite17, picture: [-12.343,-12.842,106.687,82.485], frames: 12, profile: "6 9 0,0 1.699257,0.107 6.796194,0.428 15.291646,0.961 27.18561,1.705 42.477256,2.659 50,3.127 61.167415,3.82 83.256087,5.184 91.628044,5.699 95.814022,5.956 100,6.213" },
  "k064-3": { sprite: "", spriteUrl: nordicMossSprite18, picture: [-12.343,-12.842,106.687,82.485], frames: 12, profile: "6 9 0,0 1.699257,0.107 6.796194,0.428 15.291646,0.961 27.18561,1.705 42.477256,2.659 50,3.127 61.167415,3.82 83.256087,5.184 91.628044,5.699 95.814022,5.956 100,6.213" },
  "k064-4": { sprite: "", spriteUrl: nordicMossSprite19, picture: [-12.343,-12.842,106.687,82.485], frames: 12, profile: "6 9 0,0 1.699257,0.107 6.796194,0.428 15.291646,0.961 27.18561,1.705 42.477256,2.659 50,3.127 61.167415,3.82 83.256087,5.184 91.628044,5.699 95.814022,5.956 100,6.213" },
  "k064-5": { sprite: "", spriteUrl: nordicMossSprite20, picture: [-12.343,-12.842,106.687,82.485], frames: 12, profile: "6 9 0,0 1.699257,0.107 6.796194,0.428 15.291646,0.961 27.18561,1.705 42.477256,2.659 50,3.127 61.167415,3.82 83.256087,5.184 91.628044,5.699 95.814022,5.956 100,6.213" },
  "k068": { sprite: "", spriteUrl: nordicMossSprite21, picture: [-12.42,-12.865,110.839,82.635], frames: 12, profile: "6 9 0,0 1.645771,0.089 6.582276,0.357 14.810322,0.803 26.32991,1.427 41.140232,2.225 50,2.701 59.242095,3.197 80.635499,4.341 90.31775,4.857 95.158875,5.115 100,5.372" },
  "k068b": { sprite: "", spriteUrl: nordicMossSprite22, picture: [-12.414,-12.864,110.827,82.626], frames: 12, profile: "6 9 0,0 1.649463,0.091 6.597044,0.362 14.843551,0.813 26.388984,1.443 41.232535,2.251 50,2.727 59.375012,3.235 80.816415,4.392 90.408207,4.908 95.204104,5.166 100,5.423" },
  "k068c": { sprite: "", spriteUrl: nordicMossSprite23, picture: [-12.421,-12.865,110.842,82.637], frames: 12, profile: "6 9 0,0 1.644821,0.089 6.57848,0.356 14.801781,0.801 26.314725,1.422 41.116506,2.218 50,2.695 59.207929,3.188 80.588996,4.329 90.294498,4.845 95.147249,5.102 100,5.359" },
  "k068d": { sprite: "", spriteUrl: nordicMossSprite24, picture: [-12.348,-12.849,110.696,82.528], frames: 12, profile: "6 9 0,0 1.685311,0.102 6.740417,0.407 15.166145,0.915 26.962495,1.625 42.12864,2.533 50,3.004 60.665407,3.64 82.572795,4.94 91.286397,5.455 95.643199,5.712 100,5.969" },
  "k072": { sprite: "", spriteUrl: nordicMossSprite25, picture: [-12.291,-12.841,114.583,82.48], frames: 12, profile: "6 9 0,0 1.700724,0.108 6.802063,0.43 15.304849,0.966 27.209084,1.714 42.513933,2.673 50,3.141 61.22023,3.84 83.327975,5.211 91.663988,5.726 95.831994,5.983 100,6.24" },
  "k072b": { sprite: "", spriteUrl: nordicMossSprite26, picture: [-12.326,-12.849,114.652,82.53], frames: 12, profile: "6 9 0,0 1.684753,0.102 6.738186,0.406 15.161124,0.913 26.953568,1.621 42.114692,2.529 50,2.999 60.645321,3.633 82.545456,4.931 91.272728,5.446 95.636364,5.703 100,5.96" },
  "k072c": { sprite: "", spriteUrl: nordicMossSprite27, picture: [-12.4,-12.865,114.801,82.637], frames: 12, profile: "6 9 0,0 1.644797,0.089 6.578382,0.356 14.801561,0.801 26.314333,1.422 41.115894,2.218 50,2.695 59.207049,3.188 80.587797,4.328 90.293899,4.844 95.146949,5.102 100,5.359" },
  "k072-4": { sprite: "", spriteUrl: nordicMossSprite28, picture: [-12.291,-12.841,114.583,82.48], frames: 12, profile: "6 9 0,0 1.700724,0.108 6.802063,0.43 15.304849,0.966 27.209084,1.714 42.513933,2.673 50,3.141 61.22023,3.84 83.327975,5.211 91.663988,5.726 95.831994,5.983 100,6.24" },
  "k072-5": { sprite: "", spriteUrl: nordicMossSprite29, picture: [-12.291,-12.841,114.583,82.48], frames: 12, profile: "6 9 0,0 1.700724,0.108 6.802063,0.43 15.304849,0.966 27.209084,1.714 42.513933,2.673 50,3.141 61.22023,3.84 83.327975,5.211 91.663988,5.726 95.831994,5.983 100,6.24" },
  "k076": { sprite: "", spriteUrl: nordicMossSprite30, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k076-2": { sprite: "", spriteUrl: nordicMossSprite31, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k076-3": { sprite: "", spriteUrl: nordicMossSprite32, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k076-4": { sprite: "", spriteUrl: nordicMossSprite33, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k076-5": { sprite: "", spriteUrl: nordicMossSprite34, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k076-6": { sprite: "", spriteUrl: nordicMossSprite35, picture: [-12.387,-12.867,118.774,82.647], frames: 12, profile: "6 9 0,0 1.640491,0.088 6.56116,0.352 14.76281,0.79 26.245443,1.403 41.008253,2.189 50,2.666 59.052046,3.145 80.37682,4.27 90.18841,4.786 95.094205,5.044 100,5.301" },
  "k080": { sprite: "", spriteUrl: nordicMossSprite36, picture: [-12.348,-12.863,122.695,82.622], frames: 12, profile: "6 9 0,0 1.651059,0.091 6.603427,0.364 14.857912,0.817 26.414516,1.451 41.272428,2.263 50,2.738 59.432458,3.251 80.894606,4.415 90.447303,4.93 95.223651,5.188 100,5.445" },
  "k080-2": { sprite: "", spriteUrl: nordicMossSprite37, picture: [-12.348,-12.863,122.695,82.622], frames: 12, profile: "6 9 0,0 1.651059,0.091 6.603427,0.364 14.857912,0.817 26.414516,1.451 41.272428,2.263 50,2.738 59.432458,3.251 80.894606,4.415 90.447303,4.93 95.223651,5.188 100,5.445" },
  "k080-3": { sprite: "", spriteUrl: nordicMossSprite38, picture: [-12.348,-12.863,122.695,82.622], frames: 12, profile: "6 9 0,0 1.651059,0.091 6.603427,0.364 14.857912,0.817 26.414516,1.451 41.272428,2.263 50,2.738 59.432458,3.251 80.894606,4.415 90.447303,4.93 95.223651,5.188 100,5.445" },
  "k080-4": { sprite: "", spriteUrl: nordicMossSprite39, picture: [-12.348,-12.863,122.695,82.622], frames: 12, profile: "6 9 0,0 1.651059,0.091 6.603427,0.364 14.857912,0.817 26.414516,1.451 41.272428,2.263 50,2.738 59.432458,3.251 80.894606,4.415 90.447303,4.93 95.223651,5.188 100,5.445" },
  "k080-5": { sprite: "", spriteUrl: nordicMossSprite40, picture: [-12.348,-12.863,122.695,82.622], frames: 12, profile: "6 9 0,0 1.651059,0.091 6.603427,0.364 14.857912,0.817 26.414516,1.451 41.272428,2.263 50,2.738 59.432458,3.251 80.894606,4.415 90.447303,4.93 95.223651,5.188 100,5.445" },
  "k084": { sprite: "", spriteUrl: nordicMossSprite41, picture: [-12.343,-12.867,126.686,82.643], frames: 12, profile: "6 9 0,0 1.642325,0.088 6.568497,0.354 14.779318,0.795 26.274791,1.411 41.05411,2.201 50,2.678 59.118079,3.163 80.466698,4.295 90.233349,4.811 95.116675,5.068 100,5.326" },
  "k084-2": { sprite: "", spriteUrl: nordicMossSprite42, picture: [-12.343,-12.867,126.686,82.643], frames: 12, profile: "6 9 0,0 1.642325,0.088 6.568497,0.354 14.779318,0.795 26.274791,1.411 41.05411,2.201 50,2.678 59.118079,3.163 80.466698,4.295 90.233349,4.811 95.116675,5.068 100,5.326" },
  "k084-3": { sprite: "", spriteUrl: nordicMossSprite43, picture: [-12.343,-12.867,126.686,82.643], frames: 12, profile: "6 9 0,0 1.642325,0.088 6.568497,0.354 14.779318,0.795 26.274791,1.411 41.05411,2.201 50,2.678 59.118079,3.163 80.466698,4.295 90.233349,4.811 95.116675,5.068 100,5.326" },
  "k084-4": { sprite: "", spriteUrl: nordicMossSprite44, picture: [-12.343,-12.867,126.686,82.643], frames: 12, profile: "6 9 0,0 1.642325,0.088 6.568497,0.354 14.779318,0.795 26.274791,1.411 41.05411,2.201 50,2.678 59.118079,3.163 80.466698,4.295 90.233349,4.811 95.116675,5.068 100,5.326" },
  "k084-5": { sprite: "", spriteUrl: nordicMossSprite45, picture: [-12.343,-12.867,126.686,82.643], frames: 12, profile: "6 9 0,0 1.642325,0.088 6.568497,0.354 14.779318,0.795 26.274791,1.411 41.05411,2.201 50,2.678 59.118079,3.163 80.466698,4.295 90.233349,4.811 95.116675,5.068 100,5.326" },
  "k088": { sprite: "", spriteUrl: nordicMossSprite46, picture: [-12.319,-12.866,130.637,82.638], frames: 12, profile: "6 9 0,0 1.644345,0.089 6.576574,0.356 14.797493,0.8 26.307102,1.42 41.104595,2.215 50,2.692 59.190778,3.183 80.565651,4.322 90.282825,4.838 95.141413,5.096 100,5.353" },
  "k088b": { sprite: "", spriteUrl: nordicMossSprite47, picture: [-12.267,-12.856,130.533,82.572], frames: 12, profile: "6 9 0,0 1.669925,0.097 6.678883,0.387 15.027692,0.869 26.716351,1.542 41.744043,2.406 50,2.879 60.111586,3.456 81.818979,4.692 90.909489,5.208 95.454745,5.465 100,5.722" },
  "k088c": { sprite: "", spriteUrl: nordicMossSprite48, picture: [-12.236,-12.849,130.471,82.533], frames: 12, profile: "6 9 0,0 1.683668,0.101 6.733846,0.405 15.15136,0.91 26.93621,1.616 42.08757,2.519 50,2.99 60.606266,3.619 82.492298,4.912 91.246149,5.428 95.623074,5.685 100,5.942" },
  "k088-4": { sprite: "", spriteUrl: nordicMossSprite49, picture: [-12.319,-12.866,130.637,82.638], frames: 12, profile: "6 9 0,0 1.644345,0.089 6.576574,0.356 14.797493,0.8 26.307102,1.42 41.104595,2.215 50,2.692 59.190778,3.183 80.565651,4.322 90.282825,4.838 95.141413,5.096 100,5.353" },
  "k092": { sprite: "", spriteUrl: nordicMossSprite50, picture: [-12.173,-12.842,134.345,82.484], frames: 12, profile: "6 9 0,0 1.699431,0.107 6.796891,0.428 15.293212,0.961 27.188395,1.707 42.481607,2.661 50,3.129 61.17368,3.822 83.264615,5.187 91.632308,5.702 95.816154,5.959 100,6.216" },
  "k092-2": { sprite: "", spriteUrl: nordicMossSprite51, picture: [-12.173,-12.842,134.345,82.484], frames: 12, profile: "6 9 0,0 1.699431,0.107 6.796891,0.428 15.293212,0.961 27.188395,1.707 42.481607,2.661 50,3.129 61.17368,3.822 83.264615,5.187 91.632308,5.702 95.816154,5.959 100,6.216" },
  "k092-3": { sprite: "", spriteUrl: nordicMossSprite52, picture: [-12.173,-12.842,134.345,82.484], frames: 12, profile: "6 9 0,0 1.699431,0.107 6.796891,0.428 15.293212,0.961 27.188395,1.707 42.481607,2.661 50,3.129 61.17368,3.822 83.264615,5.187 91.632308,5.702 95.816154,5.959 100,6.216" },
  "k092-4": { sprite: "", spriteUrl: nordicMossSprite53, picture: [-12.173,-12.842,134.345,82.484], frames: 12, profile: "6 9 0,0 1.699431,0.107 6.796891,0.428 15.293212,0.961 27.188395,1.707 42.481607,2.661 50,3.129 61.17368,3.822 83.264615,5.187 91.632308,5.702 95.816154,5.959 100,6.216" },
  "k096": { sprite: "", spriteUrl: nordicMossSprite54, picture: [-12.273,-12.865,138.545,82.632], frames: 12, profile: "6 9 0,0 1.646691,0.09 6.585957,0.358 14.818605,0.806 26.344634,1.431 41.163239,2.232 50,2.708 59.275226,3.207 80.680594,4.354 90.340297,4.87 95.170149,5.127 100,5.385" },
  "k096b": { sprite: "", spriteUrl: nordicMossSprite55, picture: [-12.242,-12.859,138.484,82.596], frames: 12, profile: "6 9 0,0 1.66113,0.094 6.643705,0.375 14.948539,0.844 26.575633,1.499 41.524172,2.337 50,2.811 59.794971,3.358 81.388028,4.559 90.694014,5.075 95.347007,5.332 100,5.589" },
  "k096c": { sprite: "", spriteUrl: nordicMossSprite56, picture: [-12.161,-12.844,138.322,82.499], frames: 12, profile: "6 9 0,0 1.694754,0.105 6.778187,0.421 15.251128,0.946 27.113577,1.679 42.364705,2.618 50,3.086 61.005341,3.76 83.035486,5.103 91.517743,5.618 95.758871,5.875 100,6.132" },
  "k096-4": { sprite: "", spriteUrl: nordicMossSprite57, picture: [-12.273,-12.865,138.545,82.632], frames: 12, profile: "6 9 0,0 1.646691,0.09 6.585957,0.358 14.818605,0.806 26.344634,1.431 41.163239,2.232 50,2.708 59.275226,3.207 80.680594,4.354 90.340297,4.87 95.170149,5.127 100,5.385" },
  "k096-5": { sprite: "", spriteUrl: nordicMossSprite58, picture: [-12.273,-12.865,138.545,82.632], frames: 12, profile: "6 9 0,0 1.646691,0.09 6.585957,0.358 14.818605,0.806 26.344634,1.431 41.163239,2.232 50,2.708 59.275226,3.207 80.680594,4.354 90.340297,4.87 95.170149,5.127 100,5.385" },
  "k100": { sprite: "", spriteUrl: nordicMossSprite59, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100b": { sprite: "", spriteUrl: nordicMossSprite60, picture: [-12.188,-12.853,142.377,82.559], frames: 12, profile: "6 9 0,0 1.674725,0.098 6.698079,0.393 15.070882,0.883 26.793135,1.567 41.864017,2.444 50,2.916 60.284348,3.512 82.054129,4.767 91.027064,5.283 95.513532,5.54 100,5.797" },
  "k100c": { sprite: "", spriteUrl: nordicMossSprite61, picture: [-12.189,-12.854,142.378,82.559], frames: 12, profile: "6 9 0,0 1.674564,0.098 6.697436,0.393 15.069435,0.882 26.790563,1.567 41.859999,2.443 50,2.915 60.278562,3.51 82.046254,4.765 91.023127,5.28 95.511563,5.537 100,5.794" },
  "k100d": { sprite: "", spriteUrl: nordicMossSprite62, picture: [-12.222,-12.86,142.444,82.598], frames: 12, profile: "6 9 0,0 1.660331,0.094 6.640511,0.375 14.941353,0.842 26.562856,1.495 41.504209,2.331 50,2.805 59.766224,3.35 81.3489,4.547 90.67445,5.063 95.337225,5.32 100,5.578" },
  "k100-5": { sprite: "", spriteUrl: nordicMossSprite63, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-6": { sprite: "", spriteUrl: nordicMossSprite64, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-7": { sprite: "", spriteUrl: nordicMossSprite65, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-8": { sprite: "", spriteUrl: nordicMossSprite66, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-9": { sprite: "", spriteUrl: nordicMossSprite67, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-10": { sprite: "", spriteUrl: nordicMossSprite68, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-11": { sprite: "", spriteUrl: nordicMossSprite69, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-12": { sprite: "", spriteUrl: nordicMossSprite70, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-13": { sprite: "", spriteUrl: nordicMossSprite71, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-14": { sprite: "", spriteUrl: nordicMossSprite72, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-15": { sprite: "", spriteUrl: nordicMossSprite73, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-16": { sprite: "", spriteUrl: nordicMossSprite74, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-17": { sprite: "", spriteUrl: nordicMossSprite75, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-18": { sprite: "", spriteUrl: nordicMossSprite76, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-19": { sprite: "", spriteUrl: nordicMossSprite77, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k100-20": { sprite: "", spriteUrl: nordicMossSprite78, picture: [-12.235,-12.862,142.471,82.613], frames: 12, profile: "6 9 0,0 1.654357,0.092 6.616617,0.367 14.887591,0.826 26.467279,1.466 41.35487,2.287 50,2.762 59.551176,3.286 81.056195,4.461 90.528097,4.977 95.264049,5.234 100,5.491" },
  "k104": { sprite: "", spriteUrl: nordicMossSprite79, picture: [-12.183,-12.857,146.367,82.578], frames: 12, profile: "6 9 0,0 1.667624,0.096 6.669677,0.384 15.006977,0.862 26.679525,1.531 41.686502,2.387 50,2.861 60.028727,3.43 81.706198,4.657 90.853099,5.172 95.42655,5.43 100,5.687" },
  "k104b": { sprite: "", spriteUrl: nordicMossSprite80, picture: [-12.155,-12.851,146.31,82.547], frames: 12, profile: "6 9 0,0 1.678949,0.1 6.714972,0.398 15.108892,0.896 26.86071,1.59 41.969602,2.479 50,2.951 60.436391,3.562 82.261078,4.835 91.130539,5.35 95.565269,5.607 100,5.864" },
  "k104c": { sprite: "", spriteUrl: nordicMossSprite81, picture: [-12.197,-12.859,146.394,82.594], frames: 12, profile: "6 9 0,0 1.661912,0.094 6.646835,0.376 14.955583,0.846 26.588155,1.502 41.543737,2.343 50,2.817 59.823145,3.367 81.426377,4.571 90.713188,5.086 95.356594,5.344 100,5.601" },
  "k104-4": { sprite: "", spriteUrl: nordicMossSprite82, picture: [-12.183,-12.857,146.367,82.578], frames: 12, profile: "6 9 0,0 1.667624,0.096 6.669677,0.384 15.006977,0.862 26.679525,1.531 41.686502,2.387 50,2.861 60.028727,3.43 81.706198,4.657 90.853099,5.172 95.42655,5.43 100,5.687" },
  "k104-5": { sprite: "", spriteUrl: nordicMossSprite83, picture: [-12.183,-12.857,146.367,82.578], frames: 12, profile: "6 9 0,0 1.667624,0.096 6.669677,0.384 15.006977,0.862 26.679525,1.531 41.686502,2.387 50,2.861 60.028727,3.43 81.706198,4.657 90.853099,5.172 95.42655,5.43 100,5.687" },
  "k108": { sprite: "", spriteUrl: nordicMossSprite84, picture: [-12.169,-12.858,150.338,82.587], frames: 12, profile: "6 9 0,0 1.664554,0.095 6.657399,0.38 14.979351,0.854 26.63041,1.515 41.609761,2.363 50,2.837 59.918219,3.396 81.555784,4.61 90.777892,5.126 95.388946,5.383 100,5.64" },
  "k108b": { sprite: "", spriteUrl: nordicMossSprite85, picture: [-12.149,-12.854,150.298,82.565], frames: 12, profile: "6 9 0,0 1.672602,0.098 6.68959,0.39 15.051782,0.877 26.759178,1.556 41.81096,2.427 50,2.899 60.207946,3.487 81.950137,4.734 90.975068,5.249 95.487534,5.506 100,5.763" },
  "k108c": { sprite: "", spriteUrl: nordicMossSprite86, picture: [-12.149,-12.854,150.297,82.565], frames: 12, profile: "6 9 0,0 1.672637,0.098 6.689727,0.39 15.05209,0.877 26.759726,1.556 41.811816,2.427 50,2.9 60.20918,3.487 81.951816,4.734 90.975908,5.25 95.487954,5.507 100,5.764" },
  "k108d": { sprite: "", spriteUrl: nordicMossSprite87, picture: [-12.207,-12.864,150.413,82.628], frames: 12, profile: "6 9 0,0 1.648369,0.09 6.592669,0.36 14.833708,0.81 26.371485,1.438 41.205192,2.243 50,2.72 59.335638,3.224 80.762823,4.377 90.381411,4.893 95.190706,5.15 100,5.408" },
  "k112": { sprite: "", spriteUrl: nordicMossSprite88, picture: [-12.176,-12.863,154.352,82.618], frames: 12, profile: "6 9 0,0 1.652423,0.091 6.608882,0.365 14.870187,0.821 26.436338,1.457 41.306526,2.273 50,2.748 59.481559,3.266 80.961438,4.434 90.480719,4.949 95.240359,5.207 100,5.464" },
  "k112-2": { sprite: "", spriteUrl: nordicMossSprite89, picture: [-12.176,-12.863,154.352,82.618], frames: 12, profile: "6 9 0,0 1.652423,0.091 6.608882,0.365 14.870187,0.821 26.436338,1.457 41.306526,2.273 50,2.748 59.481559,3.266 80.961438,4.434 90.480719,4.949 95.240359,5.207 100,5.464" },
  "k112-3": { sprite: "", spriteUrl: nordicMossSprite90, picture: [-12.176,-12.863,154.352,82.618], frames: 12, profile: "6 9 0,0 1.652423,0.091 6.608882,0.365 14.870187,0.821 26.436338,1.457 41.306526,2.273 50,2.748 59.481559,3.266 80.961438,4.434 90.480719,4.949 95.240359,5.207 100,5.464" },
  "k112-4": { sprite: "", spriteUrl: nordicMossSprite91, picture: [-12.176,-12.863,154.352,82.618], frames: 12, profile: "6 9 0,0 1.652423,0.091 6.608882,0.365 14.870187,0.821 26.436338,1.457 41.306526,2.273 50,2.748 59.481559,3.266 80.961438,4.434 90.480719,4.949 95.240359,5.207 100,5.464" },
  "k116": { sprite: "", spriteUrl: nordicMossSprite92, picture: [-12.098,-12.853,158.196,82.559], frames: 12, profile: "6 9 0,0 1.674818,0.098 6.69845,0.393 15.071718,0.883 26.794621,1.568 41.866339,2.445 50,2.917 60.287692,3.513 82.05868,4.769 91.02934,5.284 95.51467,5.541 100,5.798" },
  "k116-2": { sprite: "", spriteUrl: nordicMossSprite93, picture: [-12.098,-12.853,158.196,82.559], frames: 12, profile: "6 9 0,0 1.674818,0.098 6.69845,0.393 15.071718,0.883 26.794621,1.568 41.866339,2.445 50,2.917 60.287692,3.513 82.05868,4.769 91.02934,5.284 95.51467,5.541 100,5.798" },
  "k116-3": { sprite: "", spriteUrl: nordicMossSprite94, picture: [-12.098,-12.853,158.196,82.559], frames: 12, profile: "6 9 0,0 1.674818,0.098 6.69845,0.393 15.071718,0.883 26.794621,1.568 41.866339,2.445 50,2.917 60.287692,3.513 82.05868,4.769 91.02934,5.284 95.51467,5.541 100,5.798" },
  "k120": { sprite: "", spriteUrl: nordicMossSprite95, picture: [-12.031,-12.847,162.062,82.513], frames: 12, profile: "6 9 0,0 1.690114,0.104 6.759627,0.414 15.209369,0.931 27.039338,1.652 42.248707,2.576 50,3.045 60.838303,3.7 82.808128,5.022 91.404064,5.537 95.702032,5.794 100,6.051" },
  "k120-2": { sprite: "", spriteUrl: nordicMossSprite96, picture: [-12.031,-12.847,162.062,82.513], frames: 12, profile: "6 9 0,0 1.690114,0.104 6.759627,0.414 15.209369,0.931 27.039338,1.652 42.248707,2.576 50,3.045 60.838303,3.7 82.808128,5.022 91.404064,5.537 95.702032,5.794 100,6.051" },
  "k120-3": { sprite: "", spriteUrl: nordicMossSprite97, picture: [-12.031,-12.847,162.062,82.513], frames: 12, profile: "6 9 0,0 1.690114,0.104 6.759627,0.414 15.209369,0.931 27.039338,1.652 42.248707,2.576 50,3.045 60.838303,3.7 82.808128,5.022 91.404064,5.537 95.702032,5.794 100,6.051" },
  "k124": { sprite: "", spriteUrl: nordicMossSprite98, picture: [-12.046,-12.852,166.091,82.551], frames: 12, profile: "6 9 0,0 1.677337,0.099 6.708528,0.396 15.094394,0.891 26.834934,1.581 41.929328,2.466 50,2.938 60.378397,3.543 82.18214,4.809 91.09107,5.324 95.545535,5.581 100,5.838" },
  "k124-2": { sprite: "", spriteUrl: nordicMossSprite99, picture: [-12.046,-12.852,166.091,82.551], frames: 12, profile: "6 9 0,0 1.677337,0.099 6.708528,0.396 15.094394,0.891 26.834934,1.581 41.929328,2.466 50,2.938 60.378397,3.543 82.18214,4.809 91.09107,5.324 95.545535,5.581 100,5.838" },
  "k124-3": { sprite: "", spriteUrl: nordicMossSprite100, picture: [-12.046,-12.852,166.091,82.551], frames: 12, profile: "6 9 0,0 1.677337,0.099 6.708528,0.396 15.094394,0.891 26.834934,1.581 41.929328,2.466 50,2.938 60.378397,3.543 82.18214,4.809 91.09107,5.324 95.545535,5.581 100,5.838" },
  "k124-4": { sprite: "", spriteUrl: nordicMossSprite101, picture: [-12.046,-12.852,166.091,82.551], frames: 12, profile: "6 9 0,0 1.677337,0.099 6.708528,0.396 15.094394,0.891 26.834934,1.581 41.929328,2.466 50,2.938 60.378397,3.543 82.18214,4.809 91.09107,5.324 95.545535,5.581 100,5.838" },
  "k128": { sprite: "", spriteUrl: nordicMossSprite102, picture: [-12.006,-12.85,170.012,82.535], frames: 12, profile: "6 9 0,0 1.682991,0.101 6.731139,0.404 15.14527,0.908 26.925383,1.612 42.070653,2.513 50,2.984 60.581905,3.611 82.459139,4.901 91.229569,5.416 95.614785,5.674 100,5.931" },
  "k128-2": { sprite: "", spriteUrl: nordicMossSprite103, picture: [-12.006,-12.85,170.012,82.535], frames: 12, profile: "6 9 0,0 1.682991,0.101 6.731139,0.404 15.14527,0.908 26.925383,1.612 42.070653,2.513 50,2.984 60.581905,3.611 82.459139,4.901 91.229569,5.416 95.614785,5.674 100,5.931" },
  "k128-3": { sprite: "", spriteUrl: nordicMossSprite104, picture: [-12.006,-12.85,170.012,82.535], frames: 12, profile: "6 9 0,0 1.682991,0.101 6.731139,0.404 15.14527,0.908 26.925383,1.612 42.070653,2.513 50,2.984 60.581905,3.611 82.459139,4.901 91.229569,5.416 95.614785,5.674 100,5.931" },
  "k128-4": { sprite: "", spriteUrl: nordicMossSprite105, picture: [-12.006,-12.85,170.012,82.535], frames: 12, profile: "6 9 0,0 1.682991,0.101 6.731139,0.404 15.14527,0.908 26.925383,1.612 42.070653,2.513 50,2.984 60.581905,3.611 82.459139,4.901 91.229569,5.416 95.614785,5.674 100,5.931" },
  "k132": { sprite: "", spriteUrl: nordicMossSprite106, picture: [-11.997,-12.852,173.994,82.548], frames: 12, profile: "6 9 0,0 1.678449,0.1 6.712974,0.398 15.104398,0.894 26.85272,1.587 41.957118,2.475 50,2.947 60.418414,3.556 82.236608,4.827 91.118304,5.342 95.559152,5.599 100,5.856" },
  "k132-2": { sprite: "", spriteUrl: nordicMossSprite107, picture: [-11.997,-12.852,173.994,82.548], frames: 12, profile: "6 9 0,0 1.678449,0.1 6.712974,0.398 15.104398,0.894 26.85272,1.587 41.957118,2.475 50,2.947 60.418414,3.556 82.236608,4.827 91.118304,5.342 95.559152,5.599 100,5.856" },
  "k132-3": { sprite: "", spriteUrl: nordicMossSprite108, picture: [-11.997,-12.852,173.994,82.548], frames: 12, profile: "6 9 0,0 1.678449,0.1 6.712974,0.398 15.104398,0.894 26.85272,1.587 41.957118,2.475 50,2.947 60.418414,3.556 82.236608,4.827 91.118304,5.342 95.559152,5.599 100,5.856" },
  "k136": { sprite: "", spriteUrl: nordicMossSprite109, picture: [-11.931,-12.846,177.862,82.508], frames: 12, profile: "6 9 0,0 1.69185,0.104 6.766573,0.417 15.224996,0.936 27.06712,1.662 42.292116,2.591 50,3.06 60.900813,3.722 82.893211,5.052 91.446605,5.567 95.723303,5.824 100,6.081" },
  "k136-2": { sprite: "", spriteUrl: nordicMossSprite110, picture: [-11.931,-12.846,177.862,82.508], frames: 12, profile: "6 9 0,0 1.69185,0.104 6.766573,0.417 15.224996,0.936 27.06712,1.662 42.292116,2.591 50,3.06 60.900813,3.722 82.893211,5.052 91.446605,5.567 95.723303,5.824 100,6.081" },
  "k136-3": { sprite: "", spriteUrl: nordicMossSprite111, picture: [-11.931,-12.846,177.862,82.508], frames: 12, profile: "6 9 0,0 1.69185,0.104 6.766573,0.417 15.224996,0.936 27.06712,1.662 42.292116,2.591 50,3.06 60.900813,3.722 82.893211,5.052 91.446605,5.567 95.723303,5.824 100,6.081" },
  "k140": { sprite: "", spriteUrl: nordicMossSprite112, picture: [-11.916,-12.847,181.833,82.517], frames: 12, profile: "6 9 0,0 1.689097,0.103 6.755559,0.413 15.200216,0.927 27.023065,1.646 42.223281,2.567 50,3.036 60.80169,3.687 82.758293,5.004 91.379146,5.52 95.689573,5.777 100,6.034" },
  "k140-2": { sprite: "", spriteUrl: nordicMossSprite113, picture: [-11.916,-12.847,181.833,82.517], frames: 12, profile: "6 9 0,0 1.689097,0.103 6.755559,0.413 15.200216,0.927 27.023065,1.646 42.223281,2.567 50,3.036 60.80169,3.687 82.758293,5.004 91.379146,5.52 95.689573,5.777 100,6.034" },
  "k140-3": { sprite: "", spriteUrl: nordicMossSprite114, picture: [-11.916,-12.847,181.833,82.517], frames: 12, profile: "6 9 0,0 1.689097,0.103 6.755559,0.413 15.200216,0.927 27.023065,1.646 42.223281,2.567 50,3.036 60.80169,3.687 82.758293,5.004 91.379146,5.52 95.689573,5.777 100,6.034" },
  "k144": { sprite: "", spriteUrl: nordicMossSprite115, picture: [-11.98,-12.859,185.961,82.594], frames: 12, profile: "6 9 0,0 1.661719,0.094 6.646062,0.376 14.953844,0.846 26.585063,1.501 41.538907,2.342 50,2.816 59.816189,3.365 81.416909,4.568 90.708455,5.083 95.354227,5.341 100,5.598" },
  "k144-2": { sprite: "", spriteUrl: nordicMossSprite116, picture: [-11.98,-12.859,185.961,82.594], frames: 12, profile: "6 9 0,0 1.661719,0.094 6.646062,0.376 14.953844,0.846 26.585063,1.501 41.538907,2.342 50,2.816 59.816189,3.365 81.416909,4.568 90.708455,5.083 95.354227,5.341 100,5.598" },
  "k144-3": { sprite: "", spriteUrl: nordicMossSprite117, picture: [-11.98,-12.859,185.961,82.594], frames: 12, profile: "6 9 0,0 1.661719,0.094 6.646062,0.376 14.953844,0.846 26.585063,1.501 41.538907,2.342 50,2.816 59.816189,3.365 81.416909,4.568 90.708455,5.083 95.354227,5.341 100,5.598" },
  "k148": { sprite: "", spriteUrl: nordicMossSprite118, picture: [-11.891,-12.85,189.783,82.536], frames: 12, profile: "6 9 0,0 1.682744,0.101 6.730151,0.404 15.143047,0.907 26.92143,1.61 42.064477,2.511 50,2.982 60.573012,3.608 82.447035,4.897 91.223518,5.412 95.611759,5.67 100,5.927" },
  "k148-2": { sprite: "", spriteUrl: nordicMossSprite119, picture: [-11.891,-12.85,189.783,82.536], frames: 12, profile: "6 9 0,0 1.682744,0.101 6.730151,0.404 15.143047,0.907 26.92143,1.61 42.064477,2.511 50,2.982 60.573012,3.608 82.447035,4.897 91.223518,5.412 95.611759,5.67 100,5.927" },
  "k148-3": { sprite: "", spriteUrl: nordicMossSprite120, picture: [-11.891,-12.85,189.783,82.536], frames: 12, profile: "6 9 0,0 1.682744,0.101 6.730151,0.404 15.143047,0.907 26.92143,1.61 42.064477,2.511 50,2.982 60.573012,3.608 82.447035,4.897 91.223518,5.412 95.611759,5.67 100,5.927" },
  "k152": { sprite: "", spriteUrl: nordicMossSprite121, picture: [-11.888,-12.852,193.776,82.552], frames: 12, profile: "6 9 0,0 1.677002,0.099 6.707188,0.396 15.091379,0.89 26.829574,1.579 41.920953,2.463 50,2.935 60.366337,3.539 82.165725,4.803 91.082863,5.319 95.541431,5.576 100,5.833" },
  "k152-2": { sprite: "", spriteUrl: nordicMossSprite122, picture: [-11.888,-12.852,193.776,82.552], frames: 12, profile: "6 9 0,0 1.677002,0.099 6.707188,0.396 15.091379,0.89 26.829574,1.579 41.920953,2.463 50,2.935 60.366337,3.539 82.165725,4.803 91.082863,5.319 95.541431,5.576 100,5.833" },
  "k152-3": { sprite: "", spriteUrl: nordicMossSprite123, picture: [-11.888,-12.852,193.776,82.552], frames: 12, profile: "6 9 0,0 1.677002,0.099 6.707188,0.396 15.091379,0.89 26.829574,1.579 41.920953,2.463 50,2.935 60.366337,3.539 82.165725,4.803 91.082863,5.319 95.541431,5.576 100,5.833" },
  "k156": { sprite: "", spriteUrl: nordicMossSprite124, picture: [-11.839,-12.849,197.678,82.531], frames: 12, profile: "6 9 0,0 1.684415,0.102 6.736834,0.406 15.158083,0.912 26.948161,1.62 42.106243,2.526 50,2.996 60.633156,3.628 82.528897,4.925 91.264449,5.44 95.632224,5.697 100,5.954" },
  "k156-2": { sprite: "", spriteUrl: nordicMossSprite125, picture: [-11.839,-12.849,197.678,82.531], frames: 12, profile: "6 9 0,0 1.684415,0.102 6.736834,0.406 15.158083,0.912 26.948161,1.62 42.106243,2.526 50,2.996 60.633156,3.628 82.528897,4.925 91.264449,5.44 95.632224,5.697 100,5.954" },
  "k156-3": { sprite: "", spriteUrl: nordicMossSprite126, picture: [-11.839,-12.849,197.678,82.531], frames: 12, profile: "6 9 0,0 1.684415,0.102 6.736834,0.406 15.158083,0.912 26.948161,1.62 42.106243,2.526 50,2.996 60.633156,3.628 82.528897,4.925 91.264449,5.44 95.632224,5.697 100,5.954" },
  "k160": { sprite: "", spriteUrl: nordicMossSprite127, picture: [-11.912,-12.861,201.824,82.609], frames: 12, profile: "6 9 0,0 1.655984,0.092 6.623126,0.369 14.902235,0.83 26.493314,1.474 41.395549,2.299 50,2.774 59.609753,3.303 81.135925,4.484 90.567963,5 95.283981,5.257 100,5.515" },
  "k160-2": { sprite: "", spriteUrl: nordicMossSprite128, picture: [-11.912,-12.861,201.824,82.609], frames: 12, profile: "6 9 0,0 1.655984,0.092 6.623126,0.369 14.902235,0.83 26.493314,1.474 41.395549,2.299 50,2.774 59.609753,3.303 81.135925,4.484 90.567963,5 95.283981,5.257 100,5.515" },
  "k160-3": { sprite: "", spriteUrl: nordicMossSprite129, picture: [-11.912,-12.861,201.824,82.609], frames: 12, profile: "6 9 0,0 1.655984,0.092 6.623126,0.369 14.902235,0.83 26.493314,1.474 41.395549,2.299 50,2.774 59.609753,3.303 81.135925,4.484 90.567963,5 95.283981,5.257 100,5.515" },
  "k164": { sprite: "", spriteUrl: nordicMossSprite130, picture: [-11.814,-12.852,205.629,82.548], frames: 12, profile: "6 9 0,0 1.678492,0.1 6.713146,0.398 15.104784,0.894 26.853406,1.587 41.958191,2.475 50,2.947 60.419959,3.556 82.238712,4.827 91.119356,5.343 95.559678,5.6 100,5.857" },
  "k164-2": { sprite: "", spriteUrl: nordicMossSprite131, picture: [-11.814,-12.852,205.629,82.548], frames: 12, profile: "6 9 0,0 1.678492,0.1 6.713146,0.398 15.104784,0.894 26.853406,1.587 41.958191,2.475 50,2.947 60.419959,3.556 82.238712,4.827 91.119356,5.343 95.559678,5.6 100,5.857" },
  "k164-3": { sprite: "", spriteUrl: nordicMossSprite132, picture: [-11.814,-12.852,205.629,82.548], frames: 12, profile: "6 9 0,0 1.678492,0.1 6.713146,0.398 15.104784,0.894 26.853406,1.587 41.958191,2.475 50,2.947 60.419959,3.556 82.238712,4.827 91.119356,5.343 95.559678,5.6 100,5.857" }
};

for (const key of Object.values(NORDIC_MOSS_KEYS)) {
  if (key.spriteUrl) registerBundledKeySprite(key.spriteUrl);
}
