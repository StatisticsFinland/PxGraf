import React from 'react';
import { render, waitFor } from "@testing-library/react";
import QueryLoader from "./QueryLoader";
import { HashRouter } from "react-router-dom";
import { fetchSavedQuery } from 'api/services/queries';
import '@testing-library/jest-dom';

jest.mock('api/services/queries');
const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
    ...jest.requireActual('react-router-dom'),
    useNavigate: () => mockNavigate,
    useParams: () => ({ "*": "test-query-id" }),
}));

jest.mock('envVars', () => ({
    PxGrafUrl: 'pxGrafUrl.fi/',
    PublicUrl: 'publicUrl.fi/',
    BasePath: ''
}));

describe('Rendering test', () => {

    it('renders correctly', async () => {
        const { asFragment } = render(
            <HashRouter><QueryLoader /></HashRouter>
        );
        await waitFor(() => {
            expect(asFragment()).toMatchSnapshot();
        });
    });
});

describe('Assertion tests', () => {
    it('displays error state', async () => {
        (fetchSavedQuery as jest.Mock).mockRejectedValueOnce(new Error('fetch error'));
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByRole('alert')).toBeInTheDocument());
    });

    it('displays loading state', () => {
        (fetchSavedQuery as jest.Mock).mockImplementation(() => new Promise(() => { /* pending */ }));
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        expect(getByRole('loading')).toBeInTheDocument();
    });

    it('navigates after successful fetch', async () => {
        (fetchSavedQuery as jest.Mock).mockResolvedValueOnce({
            query: {
                tableReference: {
                    name: 'foo.px',
                    hierarchy: ['bar', 'baz'],
                },
                variableQueries: {},
            },
            settings: {}
        });
        render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(mockNavigate.mock.calls[0][0]).toEqual("/editor/bar/baz/foo.px/"));
    });

    it('displays an error if navigation rejects', async () => {
        (fetchSavedQuery as jest.Mock).mockResolvedValueOnce({
            query: { tableReference: { name: 'foo.px', hierarchy: ['bar'] } },
            settings: {}
        });
        mockNavigate.mockRejectedValueOnce(new Error('Navigation failed'));
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByRole('alert')).toHaveTextContent('Navigation failed'));
    });

    it('displays error when query response has missing tableReference', async () => {
        (fetchSavedQuery as jest.Mock).mockResolvedValueOnce({
            query: { tableReference: null, variableQueries: {} },
            settings: {}
        });
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByRole('alert')).toBeInTheDocument());
    });

    it('displays error message text from failed fetch', async () => {
        (fetchSavedQuery as jest.Mock).mockRejectedValueOnce(new Error('Network timeout'));
        const { getByText } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByText(/Network timeout/)).toBeInTheDocument());
    });

    it.each([
        ['string rejection', 'Network timeout', 'Network timeout'],
        ['object with message', { message: 'Network timeout' }, 'Network timeout'],
        ['object without message', { reason: 'failed' }, 'error.queryLoad'],
    ])('displays a useful error for a %s', async (_description, error, expected) => {
        (fetchSavedQuery as jest.Mock).mockRejectedValueOnce(error);
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByRole('alert')).toHaveTextContent(expected));
        expect(getByRole('alert')).not.toHaveTextContent('[object Object]');
    });

    it.each([
        ['null', null],
        ['undefined', undefined],
        ['number', 42],
        ['boolean', false],
    ])('uses the generic error for a %s rejection', async (_description, error) => {
        (fetchSavedQuery as jest.Mock).mockRejectedValueOnce(error);
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);
        await waitFor(() => expect(getByRole('alert')).toHaveTextContent(/^error\.queryLoad$/));
    });

    it('does not expose function source when a fetch rejection is a function', async () => {
        const functionRejection = () => 'function source';
        (fetchSavedQuery as jest.Mock).mockRejectedValueOnce(functionRejection);
        const { getByRole } = render(<HashRouter><QueryLoader /></HashRouter>);

        await waitFor(() => {
            const alert = getByRole('alert');
            expect(alert).toHaveTextContent('error.queryLoad');
            expect(alert).not.toHaveTextContent('function source');
        });
    });
});