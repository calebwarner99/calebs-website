import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Punsite } from './punsite';

describe('Punsite', () => {
  let component: Punsite;
  let fixture: ComponentFixture<Punsite>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Punsite],
    }).compileComponents();

    fixture = TestBed.createComponent(Punsite);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
