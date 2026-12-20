import asyncio
import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest
from unittest.mock import AsyncMock, MagicMock
from PIL import Image

scripts = Path(__file__).parents[1] / 'scripts'
sys.path.insert(0, str(scripts))
try:
    from atelier_playback import capture_lesson, lesson_evidence
    summarize = runpy.run_path(str(scripts / 'atelier-results.py'))['summarize']
finally:
    sys.path.pop(0)


class PlaybackTest(unittest.TestCase):
    lesson = dict(type='lesson', canvas=1, clock='Step 1')
    first = dict(seconds=2.0, visible=True, sha256='0'*64)
    last = dict(seconds=3.5, visible=True, sha256='1'*64)

    def test_progress_and_visible_pixel_change_are_both_required(self):
        for change in [dict(seconds=2.0), dict(seconds=1.9), dict(seconds=float('nan')),
                       dict(sha256='0'*64), dict(visible=False), dict(sha256=None)]:
            event = dict(self.lesson, frames=[self.first, {**self.last, **change}])
            self.assertEqual(lesson_evidence([event]), (True, False))
        event = dict(self.lesson, frames=[self.first, self.last])
        self.assertEqual(lesson_evidence([event]), (True, True))
        self.assertEqual(lesson_evidence([]), (False, False))

    def test_legacy_lesson_means_opened_only_even_if_old_summary_claimed_playback(self):
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            events = [dict(type='turn',verdict='consistent')]*3 + [self.lesson]
            path = folder/'events.jsonl'
            path.write_text(''.join(json.dumps(e)+'\n' for e in events))
            old = dict(status='needs review', playback=True, edits=True, browser=True)
            data = summarize(old,folder)
            self.assertEqual(data['status'],old['status'])
            self.assertTrue(data['lessonOpened'])
            self.assertFalse(data['playback'])
            self.assertEqual(data['stop'],'lesson opened only')

    def test_finished_lesson_replays_before_sampling_and_excludes_outside_pixels(self):
        page = MagicMock(viewport_size={'width': 100})
        position = page.get_by_role.return_value
        position.wait_for = AsyncMock()
        position.evaluate = AsyncMock(return_value=0)
        position.input_value = AsyncMock(side_effect=['1.0', '2.0'])
        node = page.locator.return_value
        node.is_visible = AsyncMock(return_value=True)
        node.bounding_box = AsyncMock(return_value=dict(x=10, y=10, width=60, height=40))
        node.evaluate = AsyncMock()
        node.count = AsyncMock(return_value=1)
        node.first.inner_text = AsyncMock(return_value='Action 1')
        page.wait_for_timeout = AsyncMock()
        replay = AsyncMock()
        node.get_by_role.return_value.click = replay
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)

            async def snap(name):
                replay.assert_awaited_once()
                image = Image.new('RGB', (100, 80), 'white')
                if name=='lesson-2':
                    image.putpixel((2,2), (0,0,0))
                image.save(folder/(name+'.png'))

            event = asyncio.run(capture_lesson(page,folder,snap))
            self.assertEqual(lesson_evidence([event]), (True, False))
