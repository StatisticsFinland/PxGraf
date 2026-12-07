import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import CellCount from './CellCount';

describe('Rendering test', () => {
    it('renders correctly with values within range', () => {
        const { asFragment } = render(<CellCount maximumSize={5} size={1} warningLimit={3} />);
        expect(asFragment()).toMatchSnapshot();
    });
    it('renders correctly with values over warning limit', () => {
        const { asFragment } = render(<CellCount maximumSize={5} size={4} warningLimit={3} />);
        expect(asFragment()).toMatchSnapshot();
    });
    it('renders correctly with values over maximum', () => {
        const { asFragment } = render(<CellCount maximumSize={5} size={6} warningLimit={3} />);
        expect(asFragment()).toMatchSnapshot();
    });
});

describe('Assertion tests', () => {
    it.each([
        [1, 'Info', 'infoText'],
        [3, 'Warning', 'warningText'],
        [4, 'Warning', 'warningText'],
        [6, 'Error', 'dangerText'],
    ])('shows the correct severity and count for size %i', (size, severity, text) => {
        render(<CellCount maximumSize={5} size={size} warningLimit={3} />);
        const alert = screen.getByRole('alert');
        expect(alert).toHaveClass(`MuiAlert-standard${severity}`);
        expect(alert).toHaveTextContent(`cellCount.${text}: ${size}/5`);
    });

    it('wraps alert in an aria-live polite region', () => {
        const { container } = render(<CellCount maximumSize={5} size={1} warningLimit={3} />);
        const liveRegion = container.querySelector('[aria-live="polite"]');
        expect(liveRegion).toBeInTheDocument();
    });
});