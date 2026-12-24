# journal

A Claude Code mod for long sessions: a pane beside the chat that tells you where things stand when you come back, without scrolling.

| Section | What it holds |
| --- | --- |
| **Needs you** | what only you can answer or do, including a question waiting on screen |
| **Answers** | what you asked and the short answer; press ☐ and it goes away, or ☑ to clear them all |
| **Running** | `●` blue: a task Claude wrote down, with an estimate; `◆` purple: a live subagent, with its real time and tokens |
| **Next** | what comes after, with estimates when there is a basis for one |
| **Done** | what was finished; what is new since you left has a star |
| **Budget** | how full the context is, up to the size at which it is compacted, and the 5-hour limit |

## Install

At the prompt of a terminal session:

```
/plugin install journal --marketplace Lucasbk38/claude-journal
```

From a shell: `claude plugin install journal --marketplace Lucasbk38/claude-journal`.

## Use

- It opens by itself when you come back to the terminal after at least 10 minutes, if something was written in it.
- `/journal` opens it at any time. In a terminal under 110 columns, type it once.
- To resize it, drag its left edge. Beside the chat it can take at most 45% of the terminal; for more, press `full window` at its top or type `/journal full`.

In **Done**, an amber star (★) is what was finished since you last left; a green check (✓) is what was already there before.

While a question or another dialog waits on screen, the wheel does not reach the pane: click `▼ more` and `▲ up` at its top to page through it.

On a phone, open the session in the Claude app (Remote Control): the journal opens by itself in the list of mods, or type `/journal`.

## How it is filled

Claude writes in it through one small tool, `board`, which costs a few tokens each time. When a turn ends without using it, the first line of the reply is added under Done, with a link to the reply. Everything stays on your computer.
