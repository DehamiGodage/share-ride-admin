/*
  ERROR BOUNDARY (P26): if any page crashes while drawing, show the 500 page instead of a blank screen.
  "resetKey" is the current address: moving to another page clears the error, so one broken page does not
  block the rest of the console. The error and its ID are written to the browser console.
*/
import { Component } from 'react';
import { newErrorId } from './errorId.js';
import ServerErrorPage from './ServerErrorPage.jsx';

export default class ErrorBoundary extends Component {
  state = { error: null, errorId: null };

  static getDerivedStateFromError(error) {
    return { error, errorId: newErrorId() };
  }

  componentDidCatch(error, info) {
    console.error(`[${this.state.errorId}]`, error, info?.componentStack);
  }

  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null, errorId: null });
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <ServerErrorPage full errorId={this.state.errorId} onRetry={() => this.setState({ error: null, errorId: null })} />;
  }
}