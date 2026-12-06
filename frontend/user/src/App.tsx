import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AppRoutes } from './routes/AppRoutes';
import { PageFluidTheme } from './components/fluid/PageFluidTheme';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <PageFluidTheme>
        <AppRoutes />
      </PageFluidTheme>
    </BrowserRouter>
  );
};

export default App;
