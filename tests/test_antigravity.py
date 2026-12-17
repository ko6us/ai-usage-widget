"""Antigravity parser tests. Run: python3 -m unittest discover tests"""
import json
import os
from pathlib import Path
import stat
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import collector  # noqa: E402


class ParserTest(unittest.TestCase):
    def test_nested_groups_with_remaining_fraction(self):
        doc = {'quotas': [
            {'modelGroup': 'Gemini', 'limits': [
                {'limitName': '5-hour', 'remainingFraction': 0.42, 'resetTime': '2026-12-17T12:00:00Z'},
                {'limitName': 'weekly', 'remainingFraction': 0.9, 'resetTime': 1766000000},
            ]},
            {'modelGroup': 'Claude and GPT', 'limits': [
                {'limitName': '5-hour', 'remainingPercent': 10},
            ]},
        ]}
        w = collector.antigravity_windows(doc)
        self.assertEqual([x['label'] for x in w], ['Gemini 5時間', 'Gemini 週間', 'Claude and GPT 5時間'])
        self.assertAlmostEqual(w[0]['usedPercent'], 58.0)
        self.assertEqual(w[1]['resetsAt'], 1766000000)
        self.assertIsInstance(w[0]['resetsAt'], int)
        self.assertAlmostEqual(w[2]['usedPercent'], 90.0)

    def test_group_filter_and_flat_rows(self):
        doc = [
            {'group': 'Gemini Pro', 'window': 'weekly', 'remaining': '75%'},
            {'group': 'GPT', 'window': '5h', 'used_percent': 20, 'resets_at': None},
        ]
        w = collector.antigravity_windows(doc, ['gemini'])
        self.assertEqual(len(w), 1)
        self.assertEqual(w[0]['label'], 'Gemini Pro 週間')
        self.assertAlmostEqual(w[0]['usedPercent'], 25.0)

    def test_count_without_total_is_ignored(self):
        self.assertEqual(collector.antigravity_windows({'group': 'Gemini', 'window': 'weekly', 'remaining': 12}), [])

    def test_unknown_shape_gives_no_windows(self):
        self.assertEqual(collector.antigravity_windows({'foo': 'bar'}), [])


class CommandTest(unittest.TestCase):
    def fake(self, body, code=0):
        d = tempfile.mkdtemp()
        p = Path(d) / 'agy'
        p.write_text('#!/bin/sh\n[ "$1" = usage ] || exit 9\ncat <<\'EOF\'\n' + body + '\nEOF\nexit ' + str(code) + '\n')
        p.chmod(p.stat().st_mode | stat.S_IEXEC)
        return str(p)

    def test_runs_official_subcommand(self):
        cmd = self.fake(json.dumps({'modelGroup': 'Gemini', 'limitName': 'weekly', 'remainingPercent': 60}))
        w = collector.antigravity_usage({'agyCommand': cmd})
        self.assertEqual(w[0]['usedPercent'], 40.0)

    def test_login_error_maps_to_auth_required(self):
        cmd = self.fake('Please sign in first', code=1)
        with self.assertRaises(collector.Failure) as ctx:
            collector.antigravity_usage({'agyCommand': cmd})
        self.assertEqual(ctx.exception.code, 'auth_required')

    def test_missing_cli(self):
        with self.assertRaises(collector.Failure) as ctx:
            collector.antigravity_usage({'agyCommand': '/nonexistent/agy'})
        self.assertEqual(ctx.exception.code, 'not_installed')


if __name__ == '__main__':
    unittest.main()
