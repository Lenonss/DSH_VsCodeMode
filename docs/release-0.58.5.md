# dsh-vscode-mode v0.58.5 — GLB/FBX 只读 3D 模型预览

日期：2026-12-29　上一版：v0.58.4

## 背景

编辑器此前只能把 GLB、FBX 当作文本或普通二进制读取，无法在页签中查看模型。此次把 3D 预览接入现有文件分流和二进制读取链路，并保持普通文件的启动与编辑流程不变。

## 改动

- 新增只读 3D 查看器：GLB/FBX 自动居中，支持旋转、缩放、平移、重置视角、线框、自动旋转、动画片段切换与播放/暂停，显示网格数、三角面数、动画数和外部资源缺失提示。
- 模型不进入文本编辑、自动保存或文本差异流程；切换页签、关闭或重新加载时释放画布、几何体、材质、贴图和临时对象地址。
- 新增同目录资源受限读取路由 `/edrv/model-asset`：只允许模型目录内的图片和 `.bin` 文件，拒绝目录穿越、符号链接逃逸、网络地址与非白名单扩展名；读取单文件上限为 64MB。
- 模型文件读取上限提升到 `256MB`；3D 查看器和 Three.js 打入独立的按需加载脚本 `lib/client.model.js`，主脚本体积基本不变。
- 更新文件打开回执，模型页签在首个画面渲染后才确认可打开；失败时显示具体错误和重试入口。
- 包版本升到 `0.58.5`，README 能力说明、安装示例与发布说明同步更新。

## 验证

| 项 | 结果 |
| --- | --- |
| TypeScript | `pnpm typecheck` 通过，0 error |
| 全量测试 | `pnpm test`：Vitest 391 个文件通过、1 个跳过，4739 通过、15 跳过（共 4754 例），42.61s；`node --test` 9/9 通过，18.51s |
| 目标测试 | `tests/modelPreview.test.ts`、`tests/modelAsset.test.ts`、`tests/modelLoader.test.ts`、`tests/receiptState.test.ts`、`tests/clientArtifacts.test.ts`、`tests/binaryRead.test.ts`、`tests/routes.test.ts`：92 通过、2 跳过（环境条件跳过） |
| 构建 | `pnpm build` 通过；`lib/index.js` 约 1.82MB、`lib/client.js` 约 1.28MB、`lib/client.model.js` 约 742KB |
| 浏览器冒烟 | 无头 Chromium 实测真实 FBX、带动画 FBX、带同目录外部贴图的 GLB：渲染、拖动、缩放、线框、自动旋转、动画播放、提示与销毁清理均通过；确认请求 `tex_Card07.png` 和 `wood.png` |
| 发布核验 | 由 GitHub Actions Release 工作流执行；发布后独立核对 npm `gitHead`、SRI/shasum、GitHub 资产 SHA-256 与包内入口 |

## 已知缺口与回退边界

- 支持 `.glb` 与 `.fbx`，不支持 `.gltf`、`.obj` 等格式，也不做模型编辑、导出或格式转换。
- 单模型读取上限为 `256MB`；超过或损坏的文件会显示错误，不分块加载。
- 同目录外部资源仅限模型目录内的图片和 `.bin` 文件；网络地址和目录外文件不会读取。
- 发布不会自动把新版本安装到当前运行的 DSH profile；需重启 DSH 并加载新宿主与客户端产物后生效。
