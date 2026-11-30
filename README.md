<p align="center">
  <img src="docs/crabs.png" alt="啾啾 ⇄ 奶球 / Jiujiu ⇄ Naiqiu" width="320">
</p>

<h1 align="center">啾啾 ⇄ 奶球 · helper-link</h1>

<p align="center">
  一个 Claude Code 插件：像聊天窗口一样，实时看你的 Claude 把活派给第二个 Claude 账号<br>
  A Claude Code mod that shows, like a chat window, the work your Claude hands to a second Claude account — live
</p>

<p align="center">
  <a href="#中文">中文</a> · <a href="#english">English</a>
</p>

<p align="center">
  <img src="docs/crab-demo.svg" alt="小螃蟹动画：额度水池和上下文小螃蟹 / Animated crabs: quota pools and the context crab" width="470">
</p>

<p align="center">
  <img src="docs/panel-v2.png" alt="面板效果图 / Screenshot of the pane" width="470">
</p>

---

## 中文

### 它是做什么的

你在一台电脑上登录了两个 Claude 账号：主会话（默认叫 **啾啾**，橙色小螃蟹）干活时，会用命令行
`claude -p` 把一部分执行活派给第二个账号（默认叫 **奶球**，蓝色小螃蟹；名字都能改）。这个插件在 Claude Code
旁边开一个面板，把两边的对话实时显示出来，方便你随时发现错误：

- **聊天气泡**：啾啾派的任务在右边（橙色），奶球的回复在左边（蓝色，支持 Markdown）。
- **每一步都看得到**：奶球每调用一次工具（读文件、跑命令、改文件……）都是一张小卡片，
  ✓ 成功、✗ 失败、◌ 进行中，点「详情」能看到命令和输出。
- **进度和花费**：顶部显示「工作中 / 已完成」、用时、工具调用次数、按标价估算的花费。
- **动态小螃蟹**：两只头像会晃、会眨眼、钳子一开一合。
- **额度水池**：第二账号的 **5 小时限额**、**周限额** 各是一个小水池，螃蟹游到哪里就是用了多少，
  旁边写着百分比、几点重置、还剩多久。用得少时是蓝螃蟹玩水溅水花；超过 70% 水开始冒泡、螃蟹
  变橙出汗；超过 90% 水沸腾冒蒸汽，变成红色的烤螃蟹。
- **上下文小螃蟹**：螃蟹一直在吃饼干、小鱼、饭团，上下文越满越胖（如 38.6k / 1M）；超过 85%
  脸发绿、冒汗；上下文被压缩时会吐一地，然后变回瘦的重新开吃。
- **自动更新**：限额每 5 分钟、每个任务做完、每次打开面板时自动更新，也可以点「刷新」。
  查限额用的是 `claude -p /usage --no-session-persistence`：只查用量、不调用模型，不耗额度，
  也不留会话记录。
- **自动弹出、自动跟随**：一派新任务面板就弹出来，并滚动到最新一条；往上翻会暂停跟随，
  出现「↓ 回到最新」。
- **多个任务**：最近 8 个任务可以来回切换。
- **不耗额度**：面板只读第二个账号写在本机的对话记录（`.jsonl` 文件），不调用任何模型。

### 安装

在终端里的 Claude Code 输入：

```
/plugin install helper-link --marketplace hanjiujiu2022/claude-helper-link
```

提示 `Add marketplace?` 时按 `y`，再按回车选择作用范围。

也可以在系统命令行里运行：

```
claude plugin install helper-link --marketplace hanjiujiu2022/claude-helper-link
```

在 Claude 桌面 App 里：点输入框旁的 **+** → **Plugins** → **Add marketplace**，
填 `hanjiujiu2022/claude-helper-link`，再点 **Add plugin**。

### 准备第二个账号

1. 安装 Claude Code 命令行（Windows 用 PowerShell）：

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

2. 用单独的配置目录启动并登录第二个账号：

   ```powershell
   $env:CLAUDE_CONFIG_DIR="$HOME\.claude-b"; claude
   ```

   进入后用 `/login` 登录另一个会员账号。

3. 之后让主会话这样派活，面板就会实时显示：

   ```powershell
   $env:CLAUDE_CONFIG_DIR="$HOME\.claude-b"; claude -p "任务说明" --permission-mode acceptEdits
   ```

### 使用

- 派活时面板会自动弹出。
- 想随时查看，输入 **`/b`**（或 `/helper-link`）。
- 两个账号的名字可以自己起：点面板里的 **「✎ 改名字」**，在两个输入框里直接打字，
  边打字边生效，不用点保存，下次打开也记得；「恢复默认」改回啾啾和奶球。每个最多 12 个字。
  （也可以在插件设置里改 `myName` 和 `helperName`；面板里改的优先。）
- 第二个账号的配置目录默认是 `~/.claude-b`。如果你用的是别的目录，在插件设置里改
  `helperConfigDir`。
- 查限额要用到 claude 命令行。默认自动找 `~/.local/bin/claude`；装在别处的话，在插件设置里填
  `claudePath`。

### 说明

- 两个账号各用各的额度。专门用多个账号绕开用量限制，可能不符合 Anthropic 的使用条款，
  请自行确认。
- 面板里的花费是按标价估算的，会员账号实际是从订阅额度里扣。

---

## English

### What it does

You have two Claude accounts signed in on one computer. While your main session
(by default **Jiujiu / 啾啾**, the orange crab) works, it hands some tasks to the second
account (by default **Naiqiu / 奶球**, the blue crab; both names can be changed) through
`claude -p`. This mod opens a pane beside
Claude Code and shows that conversation live, so you can catch mistakes as they happen:

- **Chat bubbles**: the task Jiujiu sends on the right (orange), Naiqiu's replies on the
  left (blue, rendered as Markdown).
- **Every step visible**: each tool call Naiqiu makes (read, run, edit…) is a small card —
  ✓ done, ✗ failed, ◌ running — and "详情 / details" shows the command and its output.
- **Progress and cost**: the header shows working / done, elapsed time, tool calls, and an
  estimated cost at list price.
- **Animated crabs**: both avatars bob, blink and snap their claws.
- **Quota pools**: the second account's **5-hour** and **weekly** limits are each a little pool;
  how far the crab has swum is how much is used, with the percent, reset time and time left
  beside it. Plenty left: a blue crab splashing about. Past 70%: the water bubbles and the crab
  turns orange and sweats. Past 90%: the water boils and steams, and the crab is cooked red.
- **Hungry context crab**: the crab keeps eating cookies, fish and rice balls and gets fatter
  as the context fills (e.g. 38.6k / 1M); past 85% it turns green and sweats; when the context
  is compacted it throws up, then shrinks back and starts eating again.
- **Kept up to date**: limits refresh every 5 minutes, after each task, and when you open the
  pane, or press "刷新" (refresh). They come from `claude -p /usage --no-session-persistence`, which only reads
  usage: it calls no model, uses no quota and saves no session.
- **Opens and follows by itself**: a new task opens the pane and scrolls to the latest
  message; scroll up to pause following, then press "↓ 回到最新" to jump back.
- **Several tasks**: switch between the 8 most recent ones.
- **Uses no quota**: the pane only reads the second account's local transcripts (`.jsonl`
  files). It never calls a model.

### Install

In Claude Code in a terminal:

```
/plugin install helper-link --marketplace hanjiujiu2022/claude-helper-link
```

Answer `y` to `Add marketplace?`, then press Enter to pick a scope.

Or from a shell:

```
claude plugin install helper-link --marketplace hanjiujiu2022/claude-helper-link
```

In the Claude desktop app: click **+** next to the prompt box → **Plugins** →
**Add marketplace**, enter `hanjiujiu2022/claude-helper-link`, then **Add plugin**.

### Set up the second account

1. Install the Claude Code CLI (Windows PowerShell):

   ```powershell
   irm https://claude.ai/install.ps1 | iex
   ```

2. Start it with its own config folder and sign in to the second account:

   ```powershell
   $env:CLAUDE_CONFIG_DIR="$HOME\.claude-b"; claude
   ```

   Then run `/login` and sign in to your other subscription account.

3. Have your main session hand off work like this, and the pane shows it live:

   ```powershell
   $env:CLAUDE_CONFIG_DIR="$HOME\.claude-b"; claude -p "your task" --permission-mode acceptEdits
   ```

### Use

- The pane opens by itself when a task is handed off.
- Open it any time with **`/b`** (or `/helper-link`).
- Name the two accounts whatever you like: press **"✎ 改名字" (rename)** in the pane and
  just type. Names change as you type, with no save button, and are remembered next time;
  "恢复默认" (reset) brings back 啾啾 / Jiujiu and 奶球 / Naiqiu. Up to 12 characters each.
  (The plugin settings `myName` and `helperName` work too; names set in the pane win.)
- The second account's config folder defaults to `~/.claude-b`. If yours is elsewhere,
  change `helperConfigDir` in the plugin's settings.
- Checking limits uses the claude CLI. It looks in `~/.local/bin/claude` by default; if yours
  is elsewhere, set `claudePath` in the plugin's settings.

### Notes

- Each account uses its own quota. Using several accounts just to get around usage limits
  may not be allowed by Anthropic's terms — check them yourself.
- The cost shown is an estimate at list price; subscription accounts are billed against
  their plan's usage instead.

---

License: [MIT](LICENSE)
