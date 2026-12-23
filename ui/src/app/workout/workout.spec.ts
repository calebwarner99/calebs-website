import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { Workout } from './workout';

const LIST_URL = `${environment.apiBaseUrl}/workout/workouts`;
const ABS = { id: 1, name: 'Abs' };
const LEGS = { id: 2, name: 'Legs' };

describe('Workout Timer', () => {
  let fixture: ComponentFixture<Workout>;
  let page: HTMLElement;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Workout);
    page = fixture.nativeElement as HTMLElement;
    TestBed.tick();
  });

  afterEach(() => backend.verify());

  async function respond(url: string, body: object) {
    backend.expectOne(url).flush(body);
    // Lets the response reach the page, and any request that follows from it go out.
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  }

  const respondWithList = (...workouts: object[]) => respond(LIST_URL, workouts);

  const respondWithWorkout = (workout: { id: number; name: string }) =>
    respond(`${LIST_URL}/${workout.id}`, {
      ...workout,
      exercises: [{ name: 'Plank', durationSeconds: 30 }],
    });

  const button = (label: string) =>
    [...page.querySelectorAll('button')].find((b) => b.textContent!.trim() === label);

  async function click(label: string) {
    button(label)!.click();
    TestBed.tick();
  }

  it('goes straight to the Start screen of the only Workout', async () => {
    await respondWithList(ABS);
    await respondWithWorkout(ABS);

    expect(page.querySelector('h1')!.textContent).toContain('Abs');
    expect(button('Start Workout')).toBeDefined();
    expect(page.textContent).toContain('Space or Enter to pause and resume');
    expect(button('All Workouts')).toBeUndefined();
  });
  it('lets the visitor pick from several Workouts and get back to the list', async () => {
    await respondWithList(ABS, LEGS);
    expect(button('Abs')).toBeDefined();
    expect(button('Start Workout')).toBeUndefined();

    await click('Legs');
    await respondWithWorkout(LEGS);
    expect(page.querySelector('h1')!.textContent).toContain('Legs');
    expect(button('Start Workout')).toBeDefined();

    await click('All Workouts');
    expect(button('Abs')).toBeDefined();
    expect(button('Legs')).toBeDefined();
    expect(button('Start Workout')).toBeUndefined();
  });

  const loading = () => page.querySelector('[role="status"]')?.textContent;

  const fail = async (url: string) => {
    backend.expectOne(url).flush(null, { status: 500, statusText: 'Server Error' });
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  };

  it('shows a loading indicator until the Start screen is ready', async () => {
    expect(loading()).toContain('Loading');
    await respondWithList(ABS);
    expect(loading()).toContain('Loading');
    await respondWithWorkout(ABS);
    expect(loading()).toBeUndefined();
  });

  it('says so when there are no Workouts', async () => {
    await respondWithList();

    expect(page.textContent).toContain('There are no Workouts yet.');
    expect(loading()).toBeUndefined();
  });

  it('offers Retry when the list cannot be fetched', async () => {
    await fail(LIST_URL);
    expect(page.querySelector('[role="alert"]')!.textContent).toContain('Could not load');
    expect(loading()).toBeUndefined();

    await click('Retry');
    expect(loading()).toContain('Loading');
    await respondWithList(ABS);
    await respondWithWorkout(ABS);

    expect(page.querySelector('[role="alert"]')).toBeNull();
    expect(button('Start Workout')).toBeDefined();
  });

  it('offers Retry when a Workout cannot be fetched', async () => {
    await respondWithList(ABS);
    await fail(`${LIST_URL}/1`);

    await click('Retry');
    await respondWithWorkout(ABS);

    expect(button('Start Workout')).toBeDefined();
  });

  it('keeps the way back to the list when the chosen Workout cannot be fetched', async () => {
    await respondWithList(ABS, LEGS);
    await click('Legs');
    await fail(`${LIST_URL}/2`);

    await click('All Workouts');

    expect(button('Abs')).toBeDefined();
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });
});
