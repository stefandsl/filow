// Windows SDK desktop duplication. LastPresentTime is the desktop update time on
// QueryPerformanceCounter's clock, independent of when GPU readback completes.
#include <windows.h>
#include <d3d11.h>
#include <dxgi1_2.h>
#include <wrl/client.h>
#include <algorithm>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

using Microsoft::WRL::ComPtr;
constexpr UINT width = 72, height = 96;
using Pixels = std::vector<unsigned char>;

void check(HRESULT hr) {
    if (FAILED(hr)) throw std::runtime_error("Desktop capture HRESULT " + std::to_string(hr));
}

struct Display {
    ComPtr<ID3D11Device> device;
    ComPtr<ID3D11DeviceContext> context;
    ComPtr<IDXGIOutputDuplication> duplication;
    ComPtr<ID3D11Texture2D> tile;
    RECT bounds{};

    explicit Display(POINT cursor) {
        ComPtr<IDXGIFactory1> factory;
        check(CreateDXGIFactory1(IID_PPV_ARGS(&factory)));
        for (UINT a = 0;; a++) {
            ComPtr<IDXGIAdapter1> adapter;
            if (factory->EnumAdapters1(a, &adapter) == DXGI_ERROR_NOT_FOUND) break;
            for (UINT i = 0;; i++) {
                ComPtr<IDXGIOutput> output;
                if (adapter->EnumOutputs(i, &output) == DXGI_ERROR_NOT_FOUND) break;
                DXGI_OUTPUT_DESC desc;
                check(output->GetDesc(&desc));
                if (!desc.AttachedToDesktop || !PtInRect(&desc.DesktopCoordinates, cursor)) continue;
                bounds = desc.DesktopCoordinates;
                check(D3D11CreateDevice(adapter.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, 0,
                    nullptr, 0, D3D11_SDK_VERSION, &device, nullptr, &context));
                ComPtr<IDXGIOutput1> source;
                check(output.As(&source));
                check(source->DuplicateOutput(device.Get(), &duplication));
                D3D11_TEXTURE2D_DESC region{};
                region.Width = width; region.Height = height;
                region.MipLevels = region.ArraySize = region.SampleDesc.Count = 1;
                region.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
                region.Usage = D3D11_USAGE_STAGING;
                region.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
                check(device->CreateTexture2D(&region, nullptr, &tile));
                return;
            }
        }
        throw std::runtime_error("No cursor display");
    }

    // Read only the small sampled rectangle. Nothing is saved to disk.
    bool sample(UINT timeout, UINT x, UINT y, Pixels& pixels, LARGE_INTEGER& presented) {
        DXGI_OUTDUPL_FRAME_INFO info{};
        ComPtr<IDXGIResource> resource;
        HRESULT hr = duplication->AcquireNextFrame(timeout, &info, &resource);
        if (hr == DXGI_ERROR_WAIT_TIMEOUT) return false;
        check(hr);
        ComPtr<ID3D11Texture2D> desktop;
        check(resource.As(&desktop));
        D3D11_BOX box{x, y, 0, x + width, y + height, 1};
        context->CopySubresourceRegion(tile.Get(), 0, 0, 0, 0, desktop.Get(), 0, &box);
        D3D11_MAPPED_SUBRESOURCE mapped{};
        check(context->Map(tile.Get(), 0, D3D11_MAP_READ, 0, &mapped));
        for (UINT row = 0; row < height; row++)
            memcpy(&pixels[row * width * 4], static_cast<const BYTE*>(mapped.pData) + row * mapped.RowPitch, width * 4);
        context->Unmap(tile.Get(), 0);
        check(duplication->ReleaseFrame());
        presented = info.LastPresentTime;
        return true;
    }
};

bool hasCue(const Pixels& background, const Pixels& current, bool colored) {
    if (colored) {
        int ink = 0;
        for (size_t i = 0; i < current.size(); i += 4) {
            if (abs(current[i]-215)<18 && abs(current[i+1]-59)<18 &&
                abs(current[i+2]-235)<18 && ++ink >= 5) return true;
        }
        return false;
    }
    // Verify both sides of the dot and its interior against the native layer's alpha blend.
    // Ordinary changes behind a transparent window must not count as a press.
    for (UINT row = 12; row < 75; row++) {
      for (int center = 12; center < int(width)-12; center++) {
        for (double alpha : {0.25, 0.4, 0.55, 0.65}) {
            bool matches = true;
            int change = 0;
            for (int dx : {-10, -9, -1, 0, 1, 9, 10}) {
                bool dot = abs(dx) <= 1;
                for (UINT c = 0; c < 3; c++) {
                    UINT i = (row * width + center + dx) * 4 + c;
                    int ink = dot ? 238 : (c == 0 ? 28 : 25);
                    int expected = int(background[i] + alpha * (ink - background[i]));
                    matches &= abs(current[i] - expected) <= 7;
                    change += abs(current[i] - background[i]);
                }
            }
            if (matches && change > 150) return true;
        }
      }
    }
    return false;
}

int main() try {
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    LARGE_INTEGER frequency;
    QueryPerformanceFrequency(&frequency);
    std::cout << "ready" << std::endl;
    std::string line;
    while (std::getline(std::cin, line)) {
        int limit;
        std::string mode;
        std::istringstream args(line);
        if (!(args >> limit) || limit <= 0) throw std::runtime_error("Invalid sample duration");
        args >> mode;
        bool legacy = mode == "legacy";
        bool colored = legacy || mode == "previous";
        POINT cursor;
        GetCursorPos(&cursor);
        Display display(cursor);
        auto b = display.bounds;
        int x = legacy ? cursor.x - b.left + 8 : (b.right - b.left - width)/2;
        int y = legacy ? cursor.y - b.top + 10 : 6;
        if (x < 0 || y < 0 || x + int(width) > b.right-b.left || y + int(height) > b.bottom-b.top)
            throw std::runtime_error("Sample region outside display");
        Pixels before(width * height * 4), after(before.size());
        LARGE_INTEGER presented, start, now;
        if (!display.sample(2000, x, y, before, presented)) throw std::runtime_error("No initial desktop frame");
        // Duplication can initially return a black surface while DWM attaches.
        // Take the latest settled pre-press frame as the reference for alpha blending.
        Sleep(150);
        display.sample(20, x, y, before, presented);
        if (colored && hasCue(before, before, true)) throw std::runtime_error("Indicator already visible");
        QueryPerformanceCounter(&start);
        std::cout << "armed" << std::endl;
        for (;;) {
            if (display.sample(20, x, y, after, presented) && presented.QuadPart > start.QuadPart &&
                hasCue(before, after, colored)) {
                std::cout << (presented.QuadPart-start.QuadPart)*1000.0/frequency.QuadPart << std::endl;
                break;
            }
            QueryPerformanceCounter(&now);
            if ((now.QuadPart-start.QuadPart)*1000 >= limit*frequency.QuadPart) {
                std::cout << "none" << std::endl;
                break;
            }
        }
    }
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << std::endl;
    return 1;
}
