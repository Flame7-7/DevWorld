import { useEffect, useRef } from 'react';
import { seededRandom } from '../shared/random.ts';

const width = 384;
const height = 124;
const nearBuildings = [
  { x: -7, top: 80, width: 34 }, { x: 24, top: 61, width: 17 },
  { x: 38, top: 71, width: 32 }, { x: 66, top: 83, width: 25 },
  { x: 88, top: 60, width: 22 }, { x: 105, top: 75, width: 28 },
  { x: 132, top: 89, width: 36 }, { x: 162, top: 80, width: 22 },
  { x: 181, top: 64, width: 19 }, { x: 198, top: 78, width: 30 },
  { x: 224, top: 57, width: 26 }, { x: 245, top: 70, width: 23 },
  { x: 264, top: 84, width: 31 }, { x: 290, top: 74, width: 22 },
  { x: 309, top: 52, width: 25 }, { x: 332, top: 65, width: 18 },
  { x: 345, top: 79, width: 28 }, { x: 368, top: 66, width: 25 },
];

function paintCity(city: CanvasRenderingContext2D, lights: CanvasRenderingContext2D) {
  const random = seededRandom('devworld-landing');
  city.clearRect(0, 0, width, height);
  lights.clearRect(0, 0, width, height);

  for (let x = -6; x < width; x += 11) {
    const top = 65 + Math.floor(random() * 31);
    city.fillStyle = x % 3 ? '#20192d' : '#261d34';
    city.fillRect(x, top, 12, height - top);
    city.fillRect(x + 3, top - 3, 6, 3);
  }

  nearBuildings.forEach(({ x, top, width }, index) => {
    const side = 4 + index % 3;
    city.fillStyle = index % 2 ? '#20192c' : '#241b30';
    city.fillRect(x, top, width, height - top);
    city.fillStyle = '#30243f';
    city.fillRect(x - 1, top, width + 1, 2);
    city.fillRect(x + 3, top - 3, Math.max(4, width - 9), 3);
    city.fillStyle = '#171320';
    city.fillRect(x + width - side, top + 2, side, height - top - 2);
    if (index % 4 === 1 || index === 14) {
      city.fillStyle = '#4a375a';
      city.fillRect(x + 6, top - 11, 1, 8);
      city.fillRect(x + 4, top - 9, 5, 1);
    }

    for (let wx = x + 4; wx < x + width - side - 2; wx += 5) {
      for (let wy = top + 7; wy < height - 4; wy += 8) {
        const chance = random();
        city.fillStyle = chance > .87 ? '#73536a' : '#332740';
        city.fillRect(wx, wy, 2, 3);
        if (chance > .75 && chance <= .87) {
          lights.fillStyle = index % 3 === 0 ? '#eda96d' : index % 3 === 1 ? '#bd93c7' : '#7ea7ad';
          lights.fillRect(wx, wy, 2, 3);
        }
      }
    }
  });
}

export function LandingBackdrop() {
  const city = useRef<HTMLCanvasElement>(null);
  const lights = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const buildings = city.current?.getContext('2d');
    const windows = lights.current?.getContext('2d');
    if (buildings && windows) paintCity(buildings, windows);
  }, []);

  return <div className="landing-backdrop" aria-hidden="true">
    <div className="landing-cloud landing-cloud-high" />
    <div className="landing-cloud landing-cloud-low" />
    <div className="landing-skyline">
      <canvas ref={city} width={width} height={height} />
      <canvas className="landing-skyline-lights" ref={lights} width={width} height={height} />
    </div>
  </div>;
}
