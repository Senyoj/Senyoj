"""Generate a dependency-free, GitHub-safe SVG skyline from the public calendar.

Usage: python scripts/skyline.py --user Senyoj
Optional --input calendar.html supports reproducible offline rendering.
"""
import argparse
from datetime import date
from html import escape
from html.parser import HTMLParser
import math
import json
from pathlib import Path
import random
import re
from urllib.request import Request, urlopen


class Calendar(HTMLParser):
    def __init__(self):
        super().__init__()
        self.days = {}
        self.tooltip = None
        self.text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'td' and 'data-date' in attrs:
            self.days[attrs['id']] = {'date': attrs['data-date'], 'count': None, 'level': int(attrs['data-level'])}
        if tag == 'tool-tip':
            self.tooltip = attrs.get('for')
            self.text = []

    def handle_data(self, text):
        if self.tooltip:
            self.text.append(text)

    def handle_endtag(self, tag):
        if tag == 'tool-tip' and self.tooltip:
            text = ''.join(self.text).strip()
            match = re.match(r'(No|[\d,]+) contributions? on ', text)
            if self.tooltip in self.days and match:
                self.days[self.tooltip]['count'] = 0 if match[1] == 'No' else int(match[1].replace(',', ''))
            self.tooltip = None


def parse_calendar(html):
    parser = Calendar()
    parser.feed(html)
    days = sorted(parser.days.values(), key=lambda day: day['date'])
    if len(days) < 300 or any(day['count'] is None for day in days):
        raise ValueError('Calendar markup was incomplete or changed; preserving the existing skyline.')
    for day in days:
        date.fromisoformat(day['date'])
    if len({d['date'] for d in days}) != len(days):
        raise ValueError('Duplicate calendar dates.')
    return days


def render(days, user, light=False):
    bg, ink, muted, line = ('#f4f5f0', '#202c29', '#61736c', '#dce4dc') if light else ('#0b1219', '#e1eee8', '#8da59b', '#1b3039')
    palette = ['#eff2f5','#aceebb','#4ac26b','#2da44e','#116329'] if light else ['#151b23','#033a16','#196c2e','#2ea043','#56d364']
    total = sum(day['count'] for day in days)
    peak = max(day['count'] for day in days)
    first = date.fromisoformat(days[0]['date'])
    title = f'{user}: {total:,} contributions, {days[0]["date"]} to {days[-1]["date"]}'
    svg = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 560" role="img" aria-labelledby="title desc"><title id="title">{escape(title)}</title><desc id="desc">Each building is one day of public GitHub calendar activity. Height uses a logarithmic scale. Zero-activity days remain flat.</desc>',
           f'<rect width="1200" height="560" rx="24" fill="{bg}"/>']
    rng = random.Random(11)
    for _ in range(65):
        x, y = rng.randint(36, 1164), rng.randint(140, 460)
        svg.append(f'<circle cx="{x}" cy="{y}" r="{rng.choice([.7,1,1.2])}" fill="{muted}" opacity=".25"/>')
    svg.append(f'<g fill="none" stroke="{line}" stroke-width="1"><ellipse cx="600" cy="327" rx="525" ry="147"/><ellipse cx="600" cy="327" rx="545" ry="159" stroke-dasharray="2 12"/></g>')
    svg.append(f'<g font-family="-apple-system,BlinkMacSystemFont,Segoe UI,Arial,sans-serif"><text x="46" y="51" fill="{muted}" font-size="11" letter-spacing="2">SENYOJ / ACTIVITY</text><text x="46" y="92" fill="{ink}" font-size="30" font-weight="500" letter-spacing="-1">Contribution skyline</text><text x="1154" y="53" text-anchor="end" fill="{muted}" font-size="12">{days[0]["date"]} — {days[-1]["date"]}</text>')

    def project(week, weekday):
        return (112 + week * 17.5 + weekday * 11, 354 - week * 3 + weekday * 8)

    def polygon(points, fill, opacity=1):
        coords = ' '.join(f'{x:.2f},{y:.2f}' for x,y in points)
        return f'<polygon points="{coords}" fill="{fill}" opacity="{opacity}"/>'

    buildings = []
    for day in days:
        dt = date.fromisoformat(day['date'])
        offset = (dt-first).days + (first.weekday()+1)%7
        week, weekday = divmod(offset,7)
        x,y = project(week,weekday)
        buildings.append((y,x,day))
    for y,x,day in sorted(buildings, key=lambda item: (item[0],item[1])):
        top = palette[day['level']]
        rgb = [int(top[i:i+2],16) for i in (1,3,5)]
        front = '#' + ''.join(f'{int(c*.78):02x}' for c in rgb)
        side = '#' + ''.join(f'{int(c*.57):02x}' for c in rgb)
        height = 0 if day['count'] == 0 else 8 + 120 * math.log1p(day['count']) / math.log1p(max(1,peak))
        a,b,c,d = (x,y),(x+14,y-2.4),(x+22,y+3.5),(x+8,y+5.9)
        at,bt,ct,dt = [(px,py-height) for px,py in [a,b,c,d]]
        svg.append(f'<g><title>{day["date"]}: {day["count"]} contributions</title>')
        if height:
            svg.append(polygon([d,c,ct,dt],front))
            svg.append(polygon([b,c,ct,bt],side))
            svg.append(polygon([at,bt,ct,dt],top,.72+.28*height/128))
            # Tiny floor lights give taller days a quiet architectural texture.
            for floor in range(12,int(height)-5,13):
                svg.append(f'<path d="M{x+10:.2f} {y+4-floor:.2f}l4 -.7" stroke="{top}" stroke-width="1" opacity=".38"/>')
        else:
            svg.append(polygon([a,b,c,d],line))
        svg.append('</g>')
    active = sum(day['count'] > 0 for day in days)
    svg.append(f'<path d="M46 478H1154" stroke="{line}"/><text x="46" y="512" fill="{ink}" font-size="14">{total:,} contributions</text><text x="260" y="512" fill="{muted}" font-size="12">{active} active days</text><text x="1154" y="512" text-anchor="end" fill="{muted}" font-size="12">Click to explore in 3D</text></g></svg>')
    return ''.join(svg)


def main():
    args = argparse.ArgumentParser()
    args.add_argument('--user', default='Senyoj')
    args.add_argument('--input', type=Path)
    options = args.parse_args()
    if not re.fullmatch(r'[A-Za-z0-9-]{1,39}', options.user):
        raise ValueError('Invalid GitHub username.')
    if options.input:
        html = options.input.read_text(encoding='utf-8')
    else:
        request = Request(f'https://github.com/users/{options.user}/contributions', headers={'User-Agent':'GitHub-Profile-Skyline','Accept-Language':'en-US'})
        with urlopen(request, timeout=30) as response:
            html = response.read().decode('utf-8')
    days = parse_calendar(html)
    output = Path(__file__).resolve().parents[1] / 'assets'
    output.mkdir(exist_ok=True)
    for theme in ['dark','light']:
        path = output / f'skyline-{theme}.svg'
        temporary = path.with_suffix('.tmp')
        temporary.write_text(render(days, options.user, theme=='light'), encoding='utf-8')
        temporary.replace(path)
    viewer = output.parent / 'docs'
    viewer.mkdir(exist_ok=True)
    (viewer / 'activity.json').write_text(json.dumps({'user':options.user,'days':days},separators=(',',':')),encoding='utf-8')
    print(f'Generated skyline: {len(days)} days, {sum(d["count"] for d in days):,} contributions.')


if __name__ == '__main__':
    main()
