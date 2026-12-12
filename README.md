# Pi × Tern

在 Pi 里读对话，在 Tern 里看文件。扩展不替换 Pi 的输入框、工具输出或主题；只有你主动浏览时才打开文件。

## 用法

在 Tern 里启动 Pi，已有会话执行 `/reload`。默认全屏模式下，单击助手回复或 Read / Edit / Write 标题中已链接的文件名即可预览。可用 `src/file.ts:12:3`、`src/file.ts#L12C3`、`src/file.ts:12-18`，范围定位到首行。助手回复里的路径建议用反引号，尤其是中文或含空格的路径。

回看历史消息时，如果右侧分屏让对话重新换行，Pi 会尽量把点过的文件链接留在屏幕原位。已在对话末尾时，仍跟随最新消息。

| 操作 | 效果 |
| --- | --- |
| `Alt+O` 或 `/files [搜索词]` | 在 Pi 里浏览当前会话分支的文件，输入关键词筛选 |
| `Shift+Tab` | 在文件、改动、历史之间切换，跳过空列表 |
| `↑` `↓` 或空格 | 预览；连续移动时只跟随最后的选择，焦点留在 Pi |
| `Enter` | 打开并聚焦文件，优先复用已有视图；**不保证固定**预览 |
| `Ctrl+Enter` | 另开独立分屏，适合长时间对照 |
| `Tab` / `Esc` | 把所选路径和位置插入草稿 / 退出列表 |
| `Ctrl+Alt+L` | 在 Tern 文件或 Git 块中引用选区，回到 Pi 草稿；文件无选区时引用当前行 |
| `Ctrl+F12` | Tern 原生项目文件搜索，不限于本次对话 |

也可直接输入 `/preview src/file.ts:12`、`/open src/file.ts:12:3`、`/split src/file.ts`。在文件列表里单击预览，双击打开。需要明确转到编辑器时，优先使用 `Enter` 或 `/open`：Pi 全屏正文点击不会把修饰键传给链接处理器。

**文件**按成功修改或写入、正文提及、读取分组。**改动**是本分支中 Pi 工具的写入记录，不是 Git 工作区状态，不推测 shell 命令改过哪些文件。能取得 `firstChangedLine` 时跳到首个改动行。恢复会话时只使用 Pi 保存的调用信息，包括 Code Mode 的成功子调用。**历史**保存最近 64 个成功访问的位置，只在内存中保留，切换会话分支或重载后清空。

每次打开列表时，三个视图都会跳过已删除的文件、失效的符号链接和目录。仍存在的临时文件会正常显示。预览失败不在对话中显示警告；明确打开或分屏失败时才提示原因。

## 从 Tern 引用

在 Tern 文件编辑器中选中文字后按 `Ctrl+Alt+L`，或在命令面板选择 **Pi: Quote selection**。引用取自编辑缓冲区（包括未保存内容），附带路径和行号。支持 4 MiB 以内文件的单个文本选区，选区最多 28,000 字节。Git 块请直接拖选 diff 文本，引用的是复制得到的文字，不是整个文件的补丁。文件树工具栏的「引用到 Pi」按钮可插入所选路径。

只找同一标签页内正在运行扩展的 Pi 终端。若有多个候选，会提示选择。文字插入当前光标处，不提交消息，不模拟键盘向 shell 输入。发送之前请检查选区是否包含敏感信息。

## 安装与检查

面向 Linux 本地桌面环境；已在 Pi 1.10.0、Tern 0.9.53、Node 26 上验证。需要 `/usr/bin/node`、`tern`、`xdg-utils`、`desktop-file-utils` 及当前用户的 `XDG_RUNTIME_DIR`。

```sh
./install.sh
tern plugin list
xdg-mime query default x-scheme-handler/pi-tern  # pi-tern.desktop
```

从源码直接加载；保留仓库目录。Pi 提供运行时依赖，开发时用 `npm ci` 和 `npm run check` 做类型检查及测试。改 Pi 端后执行 `/reload`，改 Tern 端后执行 `tern plugin reload pi-tern`。

安装脚本链接 Pi 扩展和 Tern 窗口插件，并为全屏模式注册一个独立的 `pi-tern:` 处理器。它只接受本会话签发的预览编号，不接受任意路径或引用文本，不改变 `file:`、浏览器或默认编辑器。普通模式保留 `file:` 链接，点击行为由终端决定。两端通过用户私有 Unix socket 通信，无额外常驻进程。非 Tern 环境不注册 Pi 操作。

## 移除

先退出相关 Pi 会话。以下为默认路径；确认链接和桌面项仍指向本仓库后执行。不会删除源码或会话。

```sh
tern plugin unlink pi-tern
unlink "${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/extensions/pi-tern"
apps=${XDG_DATA_HOME:-$HOME/.local/share}/applications
unlink "$apps/pi-tern.desktop"
update-desktop-database "$apps"
```
