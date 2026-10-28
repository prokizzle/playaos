import React from 'react';

export function Agenda(props: Record<string, unknown>) {
  return React.createElement('div', { 'data-testid': 'mock-agenda', ...props });
}

export function Calendar(props: Record<string, unknown>) {
  return React.createElement('div', { 'data-testid': 'mock-calendar', ...props });
}

export function CalendarList(props: Record<string, unknown>) {
  return React.createElement('div', { 'data-testid': 'mock-calendar-list', ...props });
}
