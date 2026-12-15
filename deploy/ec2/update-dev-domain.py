#!/usr/bin/env python3
"""Print a config with only the dev TLS server replaced; never modify the inputs.

Usage: update-dev-domain.py INSTALLED_CONFIG VERSIONED_TEMPLATE > CANDIDATE_CONFIG
The caller must run nginx -t after installing the candidate and restore its backup
on failure. This parser identifies trusted nginx blocks; nginx remains the full
configuration validator.
"""

from dataclasses import dataclass, field
from pathlib import Path
import sys


@dataclass
class Token:
    value: str
    start: int
    end: int
    punctuation: bool = False


@dataclass
class Block:
    header: list[str]
    start: int
    end: int = 0
    directives: list[list[str]] = field(default_factory=list)
    children: list["Block"] = field(default_factory=list)


def tokens(text: str) -> list[Token]:
    result = []
    index = 0
    while index < len(text):
        if text[index].isspace():
            index += 1
            continue
        if text[index] == "#":
            newline = text.find("\n", index)
            index = len(text) if newline < 0 else newline + 1
            continue
        if text[index] in "{};":
            result.append(Token(text[index], index, index + 1, True))
            index += 1
            continue
        start = index
        value = []
        quote = None
        while index < len(text):
            character = text[index]
            if character == "\\":
                if index + 1 >= len(text):
                    raise ValueError("unterminated escape")
                value.append(text[index + 1])
                index += 2
                continue
            if quote:
                if character == quote:
                    quote = None
                else:
                    value.append(character)
                index += 1
                continue
            if character in "\"'":
                quote = character
                index += 1
                continue
            if text.startswith("${", index):
                end = text.find("}", index + 2)
                if end < 0:
                    raise ValueError("unterminated nginx variable")
                value.append(text[index:end + 1])
                index = end + 1
                continue
            if character.isspace() or character in "{};#":
                break
            value.append(character)
            index += 1
        if quote:
            raise ValueError("unterminated quoted value")
        result.append(Token("".join(value), start, index))
    return result


def parse(text: str) -> Block:
    root = Block([], 0, len(text))
    stack = [root]
    pending: list[Token] = []
    for token in tokens(text):
        if not token.punctuation:
            pending.append(token)
        elif token.value == ";":
            if not pending:
                raise ValueError("empty directive")
            stack[-1].directives.append([part.value for part in pending])
            pending = []
        elif token.value == "{":
            if not pending:
                raise ValueError("block missing a directive")
            block = Block([part.value for part in pending], pending[0].start)
            stack[-1].children.append(block)
            stack.append(block)
            pending = []
        else:
            if pending:
                raise ValueError("directive missing a semicolon")
            if len(stack) == 1:
                raise ValueError("unexpected closing brace")
            stack.pop().end = token.end
    if pending or len(stack) != 1:
        raise ValueError("unfinished directive or block")
    return root


def dev_tls_block(text: str, label: str) -> Block:
    found = []
    remaining = [parse(text)]
    while remaining:
        block = remaining.pop()
        remaining.extend(block.children)
        if block.header != ["server"]:
            continue
        names = [name for directive in block.directives if directive[0] == "server_name" for name in directive[1:]]
        tls = any(directive[0] == "listen" and "ssl" in directive[1:] for directive in block.directives)
        if "dev.maonai.co.kr" not in names or not tls:
            continue
        if names != ["dev.maonai.co.kr"]:
            raise ValueError(f"{label}: dev TLS server must not contain other hostnames")
        found.append(block)
    if len(found) != 1:
        raise ValueError(f"{label}: expected exactly one dev.maonai.co.kr TLS server, found {len(found)}")
    return found[0]


def main() -> int:
    if len(sys.argv) != 3:
        print("usage: update-dev-domain.py INSTALLED_CONFIG VERSIONED_TEMPLATE", file=sys.stderr)
        return 2
    try:
        # Reading bytes avoids newline translation, including CRLF in unrelated vhosts.
        current = Path(sys.argv[1]).read_bytes().decode("utf-8")
        template = Path(sys.argv[2]).read_bytes().decode("utf-8")
        previous = dev_tls_block(current, "installed config")
        replacement = dev_tls_block(template, "versioned template")
        output = current[:previous.start] + template[replacement.start:replacement.end] + current[previous.end:]
        dev_tls_block(output, "candidate config")
        sys.stdout.buffer.write(output.encode("utf-8"))
        return 0
    except (OSError, UnicodeError, ValueError) as error:
        print(f"dev domain update refused: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
